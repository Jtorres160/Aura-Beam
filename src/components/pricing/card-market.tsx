"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { DisambiguationCandidate } from "@/types/card";
import {
  CONDITIONS, GRADERS, NO_DATA, PSA_GRADES, formatMoney,
  type CardPricing, type Condition, type Grader, type MarketQuote, type SalesSummary,
} from "@/lib/pricing/model";

const PricingHistory = dynamic(() => import("./pricing-history").then((module) => module.PricingHistory));
const selectClass = "max-w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground";
const date = (value: string) => new Date(value).toLocaleDateString(undefined, { timeZone: "UTC" });

export function pricingUrl(cardId: string, game: string) {
  return `/api/pricing/${encodeURIComponent(cardId)}?game=${encodeURIComponent(game)}`;
}

function QuoteSource({ quote }: { quote: MarketQuote }) {
  const timestamp = quote.sourceUpdatedAt ?? quote.observedAt;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">
        {quote.source} · {quote.sourceUpdatedAt ? "Updated" : "Observed"} {new Date(timestamp).toLocaleString()}
        {quote.stale && " · Stale"}
      </summary>
      <p className="mt-1 break-words">{quote.match}</p>
      {quote.sourceUrl && <a href={quote.sourceUrl} target="_blank" rel="noreferrer" className="underline">View provider quote</a>}
    </details>
  );
}

function RealizedSales({ summary, currency }: { summary: SalesSummary; currency: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <span>Median {formatMoney(summary.median, currency)}</span>
        <span>Average {formatMoney(summary.average, currency)}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {summary.source} · {summary.count} {summary.count === 1 ? "sale" : "sales"} · {date(summary.firstSoldAt)} to {date(summary.latestSoldAt)}
      </p>
      <p className="text-xs text-muted-foreground">
        Latest {formatMoney(summary.latestAmount, currency)} on {date(summary.latestSoldAt)}
        {" · "}Range {formatMoney(summary.low, currency)} to {formatMoney(summary.high, currency)}
      </p>
      {summary.sourceUpdatedAt && <p className="text-xs text-muted-foreground">Provider read {date(summary.sourceUpdatedAt)} · Up to 30 days of listings</p>}
    </div>
  );
}

function GradeValues({ quotes, sales, currency, compact }: {
  quotes: MarketQuote[]; sales: SalesSummary[]; currency: string; compact: boolean;
}) {
  const [grader, setGrader] = useState<Grader>("PSA");
  const matching = (grade: string) => quotes.filter((item) => item.grader === grader && item.grade === grade);
  const companies = GRADERS.filter((company) => company === "PSA" ||
    quotes.some((quote) => quote.grader === company) || sales.some((sale) => sale.grader === company));
  const grades = grader === "PSA" ? PSA_GRADES : [...new Set(
    [...quotes, ...sales].flatMap((item) => item.grader === grader && item.grade ? [item.grade] : []),
  )].sort((a, b) => Number(b) - Number(a));
  return (
    <section className="space-y-3">
      <h3 className="font-serif text-lg">Graded values</h3>
      <div className="grid grid-cols-2 gap-2">
        {["10", "9"].map((grade) => {
          const quote = quotes.find((item) => item.grader === "PSA" && item.grade === grade && !item.stale) ??
            quotes.find((item) => item.grader === "PSA" && item.grade === grade);
          return (
            <div key={grade} className="min-w-0 rounded-md border border-border px-3 py-2">
              <p className="text-xs font-medium text-muted-foreground">PSA {grade} estimate</p>
              <p className="mt-0.5 font-serif text-lg tabular-nums">{formatMoney(quote?.market, currency)}</p>
              {quote && <QuoteSource quote={quote} />}
            </div>
          );
        })}
      </div>
      <details open={compact ? undefined : true} className="rounded-md border border-border p-3 sm:p-4">
        <summary className="cursor-pointer text-sm font-medium">Grade-by-grade prices</summary>
        {companies.length > 1 && (
          <div className="mt-3 flex gap-2" aria-label="Grading company">
            {companies.map((company) => (
              <button type="button" key={company} aria-pressed={grader === company} onClick={() => setGrader(company)}
                className="rounded-md border border-border px-3 py-1.5 text-xs aria-pressed:border-brass/60 aria-pressed:bg-brass/10">{company}</button>
            ))}
          </div>
        )}
        <div className="mt-2">
          <table className="w-full table-fixed text-left text-xs sm:text-sm">
            <thead className="text-muted-foreground">
              <tr><th scope="col" className="w-12 py-2 sm:w-16">Grade</th><th scope="col" className="py-2 pr-2">Market estimate</th><th scope="col" className="py-2">Realized sales</th></tr>
            </thead>
            <tbody>
              {grades.map((grade) => {
                const estimates = matching(grade);
                const realized = sales.filter((item) => item.grader === grader && item.grade === grade);
                return (
                  <tr key={grade} className="border-t border-border align-top">
                    <th scope="row" className="py-2 pr-1 font-mono font-medium">{grader} {grade}</th>
                    <td className="space-y-2 py-2 pr-3">
                      {estimates.length ? estimates.map((quote) => (
                        <div key={quote.source}><p className="font-medium tabular-nums">{formatMoney(quote.market, currency)}</p><QuoteSource quote={quote} /></div>
                      )) : <span className="text-muted-foreground">{NO_DATA}</span>}
                    </td>
                    <td className="space-y-2 py-2">
                      {realized.length ? realized.map((summary) => <RealizedSales key={summary.source} summary={summary} currency={currency} />) :
                        <span className="text-muted-foreground">{NO_DATA}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function MarketData({ data, url, compact, salesDays, setSalesDays }: {
  data: CardPricing; url: string; compact: boolean; salesDays: number; setSalesDays: (days: number) => void;
}) {
  const [variant, setVariant] = useState("");
  const [selectedCurrency, setCurrency] = useState("USD");
  const [selectedCondition, setCondition] = useState<Condition | "">("");
  const [historyOpen, setHistoryOpen] = useState(!compact);
  const current = data.variants.find((option) => option.id === variant) ??
    (data.variants.length === 1 && data.identity.game !== "YUGIOH" ? data.variants[0] : null);
  const all = [...data.quotes, ...data.sales].filter((item) => item.variant === current?.id);
  const currencies = [...new Set(all.map((item) => item.currency))].sort();
  const currency = currencies.includes(selectedCurrency) ? selectedCurrency : currencies.includes("USD") ? "USD" : currencies[0] ?? "USD";
  const quotes = data.quotes.filter((item) => item.variant === current?.id && item.currency === currency);
  const sales = data.sales.filter((item) => item.variant === current?.id && item.currency === currency);
  const conditions = [...new Set([...quotes, ...sales].filter((item) => !item.grader).map((item) => item.condition ?? ""))];
  const condition = conditions.includes(selectedCondition) ? selectedCondition : conditions.includes("NM") ? "NM" : conditions[0] ?? "";
  const rawQuotes = quotes.filter((item) => !item.grader && (item.condition ?? "") === condition);
  const rawSales = sales.filter((item) => !item.grader && (item.condition ?? "") === condition);
  const recent = data.recentSales.filter((sale) => sale.variant === current?.id && sale.currency === currency);

  return (
    <div className="space-y-5">
      {data.unavailable && <p className="text-xs text-muted-foreground">Some sources are awaiting refresh or temporarily unavailable.</p>}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        {data.variants.length > 0 && (
          <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">
            Printing variant
            <select className={selectClass} value={current?.id ?? ""} onChange={(event) => setVariant(event.target.value)}>
              {!current || data.variants.length > 1 ? <option value="">Select a variant</option> : null}
              {data.variants.map((option) => <option key={option.id} value={option.id}>{option.label} · {option.language.toUpperCase()}</option>)}
            </select>
          </label>
        )}
        {currencies.length > 1 && (
          <label className="grid gap-1 text-xs text-muted-foreground">Currency
            <select className={selectClass} value={currency} onChange={(event) => setCurrency(event.target.value)}>
              {currencies.map((code) => <option key={code}>{code}</option>)}
            </select>
          </label>
        )}
        {current && <label className="grid gap-1 text-xs text-muted-foreground">Sales period
          <select className={selectClass} value={salesDays} onChange={(event) => setSalesDays(Number(event.target.value))}>
            {[7, 30, 90, 365].map((days) => <option key={days} value={days}>{days} days</option>)}
          </select>
        </label>}
      </div>
      {!current && (
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>{data.variants.length ? "Choose a printing variant to see its prices." : NO_DATA}</p>
          {data.identity.game === "YUGIOH" && <p>Artwork identified. Pricing requires a verified set, rarity and edition.</p>}
          {data.variants.length > 0 && <ul className="grid gap-1">
            {data.variants.map((option) => {
              const values = data.quotes.filter((quote) => quote.variant === option.id && !quote.grader && quote.market !== null && !quote.stale);
              const preview = values.find((quote) => quote.currency === "USD" && quote.condition === null) ??
                values.find((quote) => quote.currency === "USD" && quote.condition === "NM") ?? values[0];
              return <li key={option.id}><button type="button" className="w-full rounded border border-border px-2 py-1.5 text-left hover:bg-muted"
                onClick={() => setVariant(option.id)}>{option.label} · {preview ? `${formatMoney(preview.market, preview.currency)}${preview.condition ? ` (${preview.condition})` : ""} · ${preview.source}` : NO_DATA}</button></li>;
            })}
          </ul>}
        </div>
      )}
      {current && (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h3 className="font-serif text-lg">Raw market value</h3>
              {conditions.length > 0 && <label className="grid gap-1 text-xs text-muted-foreground">Raw condition
                <select className={selectClass} value={condition} onChange={(event) => setCondition(event.target.value as Condition | "")}>
                  {conditions.map((key) => <option key={key} value={key}>{key ? CONDITIONS[key] : "Condition unspecified"}</option>)}
                </select>
              </label>}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {rawQuotes.length ? rawQuotes.map((quote) => (
                <div key={quote.source} className="rounded-md border border-border p-3">
                  <p className="font-serif text-2xl tabular-nums">{formatMoney(quote.market, currency)}</p>
                  {quote.listingLow !== null && <p className="my-1 text-xs text-muted-foreground">Listing low {formatMoney(quote.listingLow, currency)}</p>}
                  <QuoteSource quote={quote} />
                  <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {[7, 30, 90].map((days) => {
                      const change = quote.changes?.[days as 7 | 30 | 90];
                      return <div key={days} className="flex gap-1"><dt>{days}d</dt><dd>{change === undefined ? "—" : `${change > 0 ? "+" : ""}${change.toFixed(1)}%`}</dd></div>;
                    })}
                  </dl>
                </div>
              )) : <p className="text-sm text-muted-foreground">{NO_DATA}</p>}
            </div>
            <div className="rounded-md border border-border px-3 py-2 text-sm">
              <p className="mb-1 font-medium">Recent raw sales</p>
              {rawSales.length ? rawSales.map((summary) => <RealizedSales key={summary.source} summary={summary} currency={currency} />) :
                <p className="text-xs text-muted-foreground">{NO_DATA}</p>}
            </div>
          </section>
          <GradeValues quotes={quotes} sales={sales} currency={currency} compact={compact} />
          {recent.length > 0 && <details className="rounded-md border border-border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Recent sold prices</summary>
            <ul className="mt-2 space-y-1">
              {recent.slice(0, compact ? 5 : 20).map((item) => (
                <li key={`${item.source}:${item.saleId}`} className="flex flex-wrap justify-between gap-x-2 border-t border-border py-1.5 text-xs">
                  <span>{date(item.soldAt)} · {item.grader ? `${item.grader} ${item.grade}` : item.condition ? CONDITIONS[item.condition] : "Raw"} · {item.source}
                    {item.sourceUrl && <> · <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="underline">Sold listing</a></>}
                  </span>
                  <span className="font-mono">{formatMoney(item.amount, item.currency)}</span>
                </li>
              ))}
            </ul>
          </details>}
          <details className="rounded-md border border-border p-3" open={compact ? undefined : true}
            onToggle={(event) => setHistoryOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer font-serif text-lg">Price history</summary>
            {historyOpen && <PricingHistory key={`${current.id}:${currency}`} url={url} variant={current.id} currency={currency} />}
          </details>
        </>
      )}
      {data.variants.length === 0 && <details className="rounded-md border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">PSA grades 1–10</summary>
        <dl className="mt-2 grid gap-1 sm:grid-cols-2">
          {PSA_GRADES.map((grade) => <div key={grade} className="flex justify-between gap-2"><dt>PSA {grade}</dt><dd className="text-muted-foreground">{NO_DATA}</dd></div>)}
        </dl>
      </details>}
    </div>
  );
}

export function CardMarket({ cardId, game, compact = false, onLoaded, localFixture = false }: {
  cardId: string; game: string; compact?: boolean; onLoaded?: () => void; localFixture?: boolean;
}) {
  const [salesDays, setSalesDays] = useState(90);
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ data?: CardPricing; error?: string; status?: number } | null>(null);
  const url = pricingUrl(cardId, game);

  useEffect(() => {
    if (localFixture) return;
    const controller = new AbortController();
    fetch(`${url}&salesDays=${salesDays}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!controller.signal.aborted) {
          setAnswer(response.ok ? { data: result.data } : { error: result.message, status: response.status });
          if (response.ok) onLoaded?.();
        }
      })
      .catch(() => { if (!controller.signal.aborted) setAnswer({ error: "Pricing temporarily unavailable." }); });
    return () => controller.abort();
  }, [url, salesDays, attempt, onLoaded, localFixture]);

  return (
    <section className={`rounded-lg border border-brass/35 bg-card text-card-foreground ${compact ? "p-3 sm:p-4" : "p-4 sm:p-6"}`}>
      <h2 className="mb-3 font-serif text-xl">Market overview</h2>
      {localFixture ? <p role="status" className="text-sm text-muted-foreground">Local sample. No live market quote or recorded price history.</p> :
        answer?.data ? <MarketData data={answer.data} url={url} compact={compact} salesDays={salesDays} setSalesDays={setSalesDays} /> :
        answer?.error ? (
          <p role="status" className="text-sm text-muted-foreground">
            {answer.error} {answer.status === 401 ?
              <Link className="underline underline-offset-4" href={`/login?from=${encodeURIComponent(`/cards/${cardId}`)}`}>Sign in</Link> :
              answer.status !== 404 && <button className="underline underline-offset-4" onClick={() => { setAnswer(null); setAttempt((value) => value + 1); }}>Retry</button>}
          </p>
        ) : <div role="status" aria-label="Loading market pricing" className="space-y-2"><div className="shimmer h-7 w-32 rounded" /><div className="shimmer h-10 rounded" /></div>}
    </section>
  );
}

export function CandidatePrices({ candidates }: { candidates: DisambiguationCandidate[] }) {
  const [selected, setSelected] = useState("");
  const candidate = selected === "" ? undefined : candidates[Number(selected)];
  return (
    <details className="rounded-lg border border-border bg-card p-3">
      <summary className="cursor-pointer text-sm font-medium">Compare candidate prices</summary>
      <label className="my-3 grid gap-1 text-xs text-muted-foreground">
        Candidate printing
        <select className={selectClass} value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">Choose a candidate to price</option>
          {candidates.map((item, index) => (
            <option key={`${item.externalId}:${index}`} value={index}>
              {item.game === "YUGIOH" ? `${item.name} · artwork ${index + 1}` :
                [item.name, item.setName, item.collectorNumber && `#${item.collectorNumber}`, item.rarity].filter(Boolean).join(" · ")}
            </option>
          ))}
        </select>
      </label>
      {candidate && <CardMarket key={`${candidate.game}:${candidate.externalId}`} cardId={candidate.externalId} game={candidate.game} compact localFixture={candidate.externalId.startsWith("local-fixture-")} />}
    </details>
  );
}
