"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, Sparkles, Heart, Check, Loader2, Library, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useSession } from "next-auth/react";
import { addCardToCollection } from "@/lib/collections/add-to-collection";
import { CardMarket } from "@/components/pricing/card-market";
import { ConfirmFinish, HoldingEditor, HoldingValuation, holdingLabel, type HoldingRecord } from "@/components/pricing/holding-valuation";
import type { LineValuation } from "@/lib/pricing/valuation";

/** One row of the specification block. Rendered only when the field has a
 *  value — an empty row would imply we looked and found nothing, when in fact
 *  we never recorded it. */
function Spec({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
      <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
        {label}
      </dt>
      <dd className="text-right text-sm text-foreground">{value}</dd>
    </div>
  );
}

export default function CardDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const game = useSearchParams().get("game");
  const [loadError, setLoadError] = useState("");
  const [attempt, retry] = useState(0);
  const { data: session, status: sessionStatus } = useSession();

  const [card, setCard] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [addingToWatchlist, setAddingToWatchlist] = useState(false);
  const [inWatchlist, setInWatchlist] = useState(false);
  const [addingToCollection, setAddingToCollection] = useState(false);
  const [inCollection, setInCollection] = useState(false);
  const [holding, setHolding] = useState<{ record: HoldingRecord; line?: LineValuation } | null>(null);
  const [editingHolding, setEditingHolding] = useState(false);
  /** Why the last action on this screen didn't happen. Null when nothing has
   *  failed. A click must always produce either a state change or one of these. */
  const [actionError, setActionError] = useState<string | null>(null);
  const id = typeof params.id === "string" ? params.id : "";
  const userId = session?.user?.id;

  const reloadHolding = useCallback(async (signal?: AbortSignal) => {
    if (!id || !userId) return;
    const response = await fetch(`/api/collections?card=${encodeURIComponent(id)}`, { signal });
    if (!response.ok) throw new Error("Could not load holding.");
    const json = await response.json();
    const record = json.data?.cards?.[0];
    if (signal?.aborted) return;
    setInCollection(Boolean(record));
    setHolding(record ? { record: { ...record, game: record.card.game }, line: json.valuation?.entries?.[record.id] } : null);
  }, [id, userId]);
  const refreshHolding = useCallback(() => {
    void reloadHolding().catch(() => { /* The pricing panel has its own state. */ });
  }, [reloadHolding]);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const { signal } = controller;
    const suffix = game ? "?game=" + encodeURIComponent(game) : "";
    fetch("/api/cards/" + encodeURIComponent(id) + suffix, { signal })
      .then(async (res) => {
        const json = await res.json();
        if (signal.aborted) return;
        if (res.ok && json.data) setCard(json.data);
        else if (res.status !== 404) setLoadError(json.message || "Please try again.");
      })
      .catch(() => {
        if (!signal.aborted) setLoadError("Check your connection and try again.");
      })
      .finally(() => { if (!signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [id, game, attempt]);

  useEffect(() => {
    if (!userId || !id) return;
    const controller = new AbortController();
    fetch("/api/watchlist?card=" + encodeURIComponent(id), { signal: controller.signal })
      .then(res => res.json())
      .then(json => {
        if (!controller.signal.aborted && json.success && json.data.length) setInWatchlist(true);
      })
      .catch(() => { /* Adding a card that is already watched is safe. */ });
    return () => controller.abort();
  }, [id, userId]);

  useEffect(() => {
    const controller = new AbortController();
    void reloadHolding(controller.signal).catch(() => { /* The card can render without a collection. */ });
    return () => controller.abort();
  }, [reloadHolding]);

  /**
   * Why a click can't proceed yet, or null if it can.
   *
   * This used to be `if (!session?.user?.id || !card) return;` — a bare return
   * that produced no state change, no message and no console line. A collector
   * who clicked before `useSession()` resolved saw the button sit there doing
   * literally nothing, which is indistinguishable from a broken feature. The
   * session gate is real and must stay; what it must not be is invisible.
   */
  const blockedReason = (): string | null => {
    if (!card) return "This card is still loading — try again in a moment.";
    if (sessionStatus === "loading") {
      return "Still confirming your session — try again in a second.";
    }
    if (!session?.user?.id) {
      return "You're signed out, so nothing was saved. Sign in and try again.";
    }
    return null;
  };

  const handleAddToWatchlist = async () => {
    const blocked = blockedReason();
    if (blocked) return setActionError(blocked);
    setActionError(null);
    setAddingToWatchlist(true);
    try {
      // The watchlist/add route resolves the card by local id OR externalId,
      // so we only need to pass an identifier — never a whole card object.
      const res = await fetch(`/api/watchlist/add`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cardId: card.id || card.externalId, game: card.game }),
      });
      if (res.ok) {
        setInWatchlist(true);
      } else {
        const json = await res.json().catch(() => null);
        setActionError(json?.message || "We couldn't add this card to your watchlist. Try again in a moment.");
      }
    } catch {
      setActionError("We couldn't reach Aura to add this card, so nothing was saved. Check your connection.");
    } finally {
      setAddingToWatchlist(false);
    }
  };

  const handleAddToCollection = async () => {
    const blocked = blockedReason();
    if (blocked) return setActionError(blocked);
    setActionError(null);
    setAddingToCollection(true);

    // Same contract as the scanner's "Add to Collection": the collections/add
    // route resolves by id OR externalId and owns the upsert. We pass `game` so
    // a card not yet in the local DB is re-fetched from the RIGHT source
    // (Pokémon / MTG / Yu-Gi-Oh), never assumed to be Pokémon.
    const result = await addCardToCollection({
      cardId: card.id || card.externalId,
      game: card.game,
    });

    // "In Collection" is only ever shown for an add the server confirmed.
    if (result.ok) {
      setInCollection(true);
      void reloadHolding().catch(() => setActionError("Card saved. Ownership details will load when you revisit this page."));
    }
    else setActionError(result.message);
    setAddingToCollection(false);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[50vh] space-y-4">
        <Loader2 className="h-8 w-8 text-brass animate-spin" />
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">Loading catalog entry…</p>
      </div>
    );
  }

  if (!card) {
    return (
      <div className="p-8 text-center flex flex-col items-center justify-center h-full min-h-[50vh]">
        <h1 className="font-serif text-2xl mb-2">{loadError ? "Card details unavailable" : "Card not found"}</h1>
        <p className="text-sm text-muted-foreground mb-6">{loadError || "We couldn’t find a catalog entry matching this ID."}</p>
        {loadError && <Button className="mb-3" onClick={() => {
          setLoadError("");
          setIsLoading(true);
          retry(n => n + 1);
        }}>Retry</Button>}
        <Button onClick={() => router.back()} variant="outline">Go Back</Button>
      </div>
    );
  }

  const rarity = card.rarity?.replace(/_/g, " ");
  // Live Pokémon types arrive as arrays. Stored tags use comma-separated strings.
  const readList = (raw?: string | string[] | null) =>
    (Array.isArray(raw) ? raw : raw?.split(","))?.map((s) => s.trim()).filter(Boolean).join(" · ") || null;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3 }}>
        <Button variant="ghost" className="mb-2 -ml-4 text-muted-foreground hover:text-foreground" onClick={() => router.back()}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back
        </Button>
      </motion.div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12">
        {/* Left Column: the card object in its archive frame */}
        <motion.div
          className="contents md:block md:col-span-5 lg:col-span-4"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
        >
          <div className="card-frame mx-auto w-full max-w-[14rem] md:max-w-none border border-border bg-muted shadow-[0_24px_48px_-24px_rgba(19,18,16,0.5)]">
            {(card.imageUrl || card.thumbnailUrl) ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={card.imageUrl || card.thumbnailUrl}
                alt={card.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground">
                <Sparkles className="h-10 w-10 mb-3 opacity-30" />
                <p className="font-mono text-[11px] uppercase tracking-[0.14em]">No artwork</p>
              </div>
            )}
          </div>

          <dl className="order-last md:mt-6 rounded-lg border border-border bg-card px-4 py-1">
            <Spec label="Set" value={card.setName} />
            <Spec label="Number" value={card.collectorNumber} />
            <Spec label="Rarity" value={rarity} />
            <Spec label="Type" value={readList(card.types)} />
            <Spec label="Subtype" value={readList(card.subtypes)} />
            <Spec label="Artist" value={card.artist} />
          </dl>
        </motion.div>

        {/* Right Column: valuation, recorded history, actions */}
        <motion.div
          className="min-w-0 md:col-span-7 lg:col-span-8 flex flex-col"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.2 }}
        >
          {/* Catalog caption */}
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground mb-3">
            Catalog entry
          </p>

          {/* Title & Game */}
          <div className="flex flex-wrap items-start justify-between gap-4 mb-2">
            <div>
              <h1 className="font-serif text-3xl sm:text-4xl tracking-tight leading-tight mb-2">
                {card.name}
              </h1>
              <p className="text-sm text-muted-foreground">
                {[card.setName, rarity, card.collectorNumber && `№ ${card.collectorNumber}`]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <Badge variant="outline" className="px-3 py-1 font-mono text-[10px] uppercase tracking-wide border-brass/40 text-foreground">
              {card.game}
            </Badge>
          </div>

          {/* Actions */}
          <div className="mt-4">
            {/* A refused or failed action says so, in place, every time. The
                screen never shows a saved state it hasn't been told about. */}
            {actionError && (
              <div
                role="status"
                className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-600 dark:text-amber-500"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-px" />
                <span>{actionError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
            <Button
              className="sm:flex-1 h-12"
              onClick={handleAddToCollection}
              disabled={addingToCollection || inCollection}
            >
              {addingToCollection ? <Loader2 className="h-5 w-5 animate-spin" /> : inCollection ? <><Check className="h-5 w-5 mr-2" /> In Collection</> : <><Library className="h-5 w-5 mr-2" /> Add to Collection</>}
            </Button>

            <Button
              variant="outline"
              className="sm:flex-1 h-12"
              onClick={handleAddToWatchlist}
              disabled={addingToWatchlist || inWatchlist}
            >
              {addingToWatchlist ? <Loader2 className="h-5 w-5 animate-spin" /> : inWatchlist ? <><Check className="h-5 w-5 mr-2" /> In Watchlist</> : <><Heart className="h-5 w-5 mr-2" /> Add to Watchlist</>}
            </Button>
            </div>
          </div>
          {/* Foil rule — the screen's single foil moment */}
          <div className="foil-edge h-px w-24 my-6" />

          <div className="mb-6">
            <CardMarket key={card.id} cardId={card.id} game={card.game} onLoaded={refreshHolding}
              preferredVariant={holding?.record.pricingLots[0]?.variant}
              confirm={holding && !editingHolding && holding.line?.missingCopies
                ? variant => <ConfirmFinish holding={holding.record} variant={variant} onSaved={reloadHolding} /> : undefined}
              localFixture={card.name.startsWith("LOCAL FIXTURE ·")} />
          </div>
          {userId && holding && (
            <section className="mb-6 space-y-3 rounded-lg border border-border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl">Collection value</h2>
                  <p className="text-sm text-muted-foreground">{holding.record.quantity} owned · {holdingLabel(holding.line)}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setEditingHolding((editing) => !editing)}>
                  {editingHolding ? "Close editor" : "Edit holdings"}
                </Button>
              </div>
              {holding.line && <HoldingValuation line={holding.line} />}
              {editingHolding && <HoldingEditor key={`${holding.record.id}:${holding.record.pricingRevision}:${holding.record.quantity}`}
                holding={holding.record} onSaved={async () => { await reloadHolding(); setEditingHolding(false); }} />}
            </section>
          )}

        </motion.div>
      </div>
    </div>
  );
}
