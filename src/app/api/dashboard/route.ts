import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { startOfUtcDay } from "@/lib/rate-limit";
import { getCollectionValuation } from "@/lib/pricing/collection";
import { historySeries, snapshotChanges } from "@/lib/pricing/analytics";
import { DAY, priceIdentity, variantLabel, type MarketQuote } from "@/lib/pricing/model";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }
    const userId = session.user.id;

    // 1. Fetch Primary Collection Data
    const collection = await prisma.collection.findFirst({
      where: { userId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        cards: {
          include: {
            card: true,
            pricingLots: true,
          },
        },
      },
    });

    const holdings = collection?.cards ?? [];
    const totalCards = holdings.reduce((total, holding) => total + holding.quantity, 0);
    const valuation = await getCollectionValuation(holdings).catch(() => null);
    const totals = valuation?.totals ?? {};
    const totalUsd = totals.USD ?? null;

    // 2. Fetch Recent Scans
    // cardId != null: telemetry rows for disambiguation/not-found attempts
    // have no card and would render as "Unknown Card" here.
    const recentScans = await prisma.scanHistory.findMany({
      where: { userId, cardId: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { card: true },
    });

    // 3. Format Recent Scans for Frontend
    const formattedScans = recentScans.map((scan) => ({
      id: scan.id,
      name: scan.card?.name || "Unknown Card",
      set: scan.card?.game === "YUGIOH" ? "Set unverified" : scan.card?.setName || "Unknown Set",
      game: scan.card?.game || "Unknown",
      cardId: scan.cardId,
      imageUrl: scan.card?.imageUrl || scan.card?.thumbnailUrl || null,
      confidence: scan.confidence ? `${scan.confidence}%` : "100%",
      createdAt: scan.createdAt,
    }));

    const identities = [...new Set(holdings.flatMap(({ card }) => {
      const identity = priceIdentity(card.game, card.externalId);
      return identity ? [identity.key] : [];
    }))];
    const observed = valuation?.pricedCopies && identities.length ? await prisma.pricingObservation.findMany({
      where: { identity: { in: identities }, day: { gte: new Date(Date.now() - 11 * DAY) } },
      select: { day: true, quotes: true },
    }).catch(() => []) : [];
    const series = historySeries(observed.map((row) => ({ at: row.day.toISOString(), quotes: row.quotes as unknown as MarketQuote[] })));
    const priceMovers = holdings.flatMap((holding) => (valuation?.entries[holding.id]?.lots ?? []).flatMap(({ lot, estimates }) =>
      estimates.flatMap((quote) => {
        const change = snapshotChanges(quote, series)[7];
        return change ? [{ name: holding.card.name, id: holding.id, game: holding.card.game,
          scope: `${variantLabel(quote.variant)}${lot.grader ? ` · ${lot.grader} ${lot.grade}` : ""} · ${quote.currency}`,
          source: quote.source, change }] : [];
      }),
    )).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 4);

    // 5. Portfolio history — real recorded snapshots only.
    // We opportunistically record ONE snapshot of the true collection value per
    // UTC day when the user opens Insights, so history accrues from genuine use
    // even without a scheduled cron. The chart is drawn strictly from these
    // stored points; until two days exist the client shows "building history".
    // All snapshot access is guarded so a not-yet-migrated table degrades to the
    // building-history state instead of failing the request.
    let portfolioHistory: { date: string; value: number }[] = [];
    let portfolioStatus: "building" | "ready" = "building";
    let weeklyChange: { amount: number; percent: number } | null = null;

    try {
      const todayStart = startOfUtcDay();
      const pricingBasis = "printing-usd-v1";
      if (totalUsd !== null && valuation?.missingCopies === 0 && Object.keys(totals).length === 1) {
        const id = `${pricingBasis}:${userId}:${todayStart.toISOString().slice(0, 10)}`;
        await prisma.portfolioSnapshot.upsert({
          where: { id },
          update: { totalValue: totalUsd, cardCount: totalCards, recordedAt: new Date() },
          create: { id, userId, totalValue: totalUsd, cardCount: totalCards, pricingBasis },
        });
      }

      const snapshots = await prisma.portfolioSnapshot.findMany({
        where: { userId, pricingBasis },
        orderBy: { recordedAt: "desc" },
        take: 90,
      });
      snapshots.reverse();

      portfolioHistory = snapshots.map((s) => ({
        date: s.recordedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        value: parseFloat(s.totalValue.toFixed(2)),
      }));

      // A trend needs at least two distinct days of real data.
      if (snapshots.length >= 2) {
        portfolioStatus = "ready";
        const latest = snapshots[snapshots.length - 1];
        const weekAgoCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const baseline = snapshots.find((s) => Math.abs(+s.recordedAt - +weekAgoCutoff) <= DAY);
        if (baseline && baseline.id !== latest.id && baseline.totalValue > 0 &&
          Date.now() - +latest.recordedAt <= DAY && valuation?.missingCopies === 0) {
          const amount = latest.totalValue - baseline.totalValue;
          weeklyChange = {
            amount: parseFloat(amount.toFixed(2)),
            percent: parseFloat(((amount / baseline.totalValue) * 100).toFixed(1)),
          };
        }
      }
    } catch (err) {
      // Table not migrated yet, or a transient DB issue — fall back to the
      // honest building-history state rather than surfacing an error.
      console.warn("[Dashboard] Portfolio snapshot unavailable:", (err as Error)?.message);
      portfolioHistory = [];
      portfolioStatus = "building";
      weeklyChange = null;
    }

    return NextResponse.json({
      success: true,
      data: {
        stats: {
          collectionValue: totalUsd,
          totals,
          missingCopies: valuation?.missingCopies ?? totalCards,
          cardsOwned: totalCards,
        },
        recentScans: formattedScans,
        priceMovers,
        portfolioHistory,
        portfolioStatus,
        weeklyChange,
      },
    });
  } catch (error) {
    console.error("Dashboard Fetch Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch dashboard data" },
      { status: 500 }
    );
  }
}
