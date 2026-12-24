"use client";
import Image from "next/image";
import { useState } from "react";
import Link from "next/link";
import { Plus, BookMarked, Library } from "lucide-react";
import type { Binder } from "@/lib/magic/cards";
import { useLibrary } from "./shared";
import type { CollectionValuation } from "@/lib/pricing/valuation";
import { holdingLabel, valueLabel } from "@/components/pricing/holding-valuation";
type Entry = {
  id: string;
  qty: number;
  name: string;
  game: string;
  set: string;
  cardId: string;
  imageUrl: string;
  thumbnailUrl: string;
};
const palette = ["#67b89e", "#bc935f", "#7b9cc0"];
export function CollectionSummary({
  cards,
  valuation,
}: {
  cards: Entry[];
  valuation: CollectionValuation | null;
}) {
  const counts = new Map<string, number>();
  const total = cards.reduce((sum, c) => {
    counts.set(c.game, (counts.get(c.game) ?? 0) + c.qty);
    return sum + c.qty;
  }, 0);
  return (
    <section className="tool-panel space-y-4" aria-label="Collection overview">
      <div className="flex items-center gap-3 flex-wrap justify-between">
        <div>
          <div className="tool-note">Cards owned</div>
          <strong className="text-2xl">{total.toLocaleString()}</strong>
        </div>
        <div className="text-right">
          <div className="tool-note">Estimated value</div>
          <strong className="text-xl">{valuation?.pricedCopies ? valueLabel(valuation.totals) : "—"}</strong>
        </div>
      </div>
      {total > 0 && (
        <>
          <div className="flex rounded-full overflow-hidden gap-0.5 h-2">
            {[...counts].map(([game, n], i) => (
              <div key={game} style={{ flex: n, background: palette[i % 3] }} />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {[...counts].map(([game, n], i) => (
              <span className="flex items-center gap-2" key={game}>
                <i className="size-2 rounded-full" style={{ background: palette[i % 3] }} />
                {game === "POKEMON" ? "Pokémon" : game === "YUGIOH" ? "Yu-Gi-Oh!" : "Magic"} · {n}
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
export function Binders({ cards, valuation }: { cards: Entry[]; valuation: CollectionValuation | null }) {
  const { data, save, notice, busy } = useLibrary();
  const [current, edit] = useState<Binder>();
  const [query, search] = useState("");
  const [writing, change] = useState(false);
  const [sort, order] = useState(false);
  function open(b?: Binder, create = false) {
    edit(b);
    search("");
    change(create);
  }
  async function persist(item: Binder, remove = false) {
    const result = await save(item, remove);
    if (result) open(remove ? undefined : result);
  }
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase());
  if (current)
    return (
      <div className="space-y-3">
        <div className="flex justify-between gap-2">
          <button className="tool-choice" disabled={busy} onClick={() => open()}>
            ‹ Binders
          </button>
          {writing ? (
            <button
              className="tool-action"
              disabled={busy || !current.name.trim()}
              onClick={() => persist(current)}
            >
              Save binder
            </button>
          ) : (
            <button className="tool-action" onClick={() => change(true)}>
              Edit binder
            </button>
          )}
        </div>
        {notice}
        <fieldset disabled={busy} className="space-y-3 min-w-0">
          {writing ? (
            <input
              className="tool-input w-full"
              maxLength={80}
              placeholder="Binder name"
              aria-label="Binder name"
              value={current.name}
              onChange={(e) => edit({ ...current, name: e.target.value })}
            />
          ) : (
            <h2 className="text-xl font-bold break-all">{current.name}</h2>
          )}
          <input
            type="search"
            className="tool-input w-full"
            placeholder="Find cards"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {writing && (
            <p className="tool-note">Select collection entries. Each entry includes all its copies.</p>
          )}
          <div className="divide-y bg-card rounded-xl">
            {cards
              .filter((c) => (writing || current.entryIds.includes(c.id)) && matches(c.name))
              .map((c) => {
                const row = (
                  <>
                    {c.thumbnailUrl && (
                      <Image
                        unoptimized
                        width={488}
                        height={680}
                        className="w-10 rounded"
                        alt=""
                        src={c.thumbnailUrl}
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <b>{c.name}</b>
                      <p className="tool-note">
                        {c.set} · ×{c.qty}
                      </p>
                    </div>
                    <span className="max-w-[40%] text-right text-xs [overflow-wrap:anywhere]">
                      {holdingLabel(valuation?.entries[c.id])}
                    </span>
                  </>
                );
                return writing ? (
                  <label key={c.id} className="flex items-center gap-3 p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      className="size-5 accent-primary"
                      checked={current.entryIds.includes(c.id)}
                      onChange={(e) =>
                        edit({
                          ...current,
                          entryIds: e.target.checked
                            ? [...current.entryIds, c.id]
                            : current.entryIds.filter((id) => id !== c.id),
                        })
                      }
                    />
                    {row}
                  </label>
                ) : (
                  <Link key={c.id} className="flex items-center gap-3 p-3" href={"/cards/" + c.cardId}>
                    {row}
                  </Link>
                );
              })}
          </div>
          {!cards.length && (
            <Link className="text-brass" href="/search">
              Add cards to your collection
            </Link>
          )}
          {current.id && writing && (
            <button
              className="text-destructive"
              onClick={() => {
                if (confirm("Delete this binder? Your cards will stay in your collection."))
                  void persist(current, true);
              }}
            >
              Delete binder
            </button>
          )}
        </fieldset>
      </div>
    );
  const list = data?.binders.filter((b) => matches(b.name)) ?? [];
  if (sort) list.sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <h2 className="font-semibold">My binders</h2>
        <Link href="/watchlist" className="flex items-center text-sm text-brass gap-1">
          <Library size={16} />
          Watchlist
        </Link>
      </div>
      <div className="flex gap-2">
        <input
          type="search"
          className="tool-input flex-1"
          placeholder="Search binders"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button className="tool-choice" aria-pressed={sort} onClick={() => order(!sort)}>
          A–Z
        </button>
        <button
          className="tool-action"
          aria-label="New binder"
          onClick={() => open({ id: "", name: "", entryIds: [], updatedAt: "" }, true)}
        >
          <Plus size={18} />
        </button>
      </div>
      {notice}
      {data && !list.length && (
        <p className="tool-panel text-center">
          {query ? "No matching binders" : "Use + to create your first binder."}
        </p>
      )}
      {list.map((b, i) => {
        const ids = new Set(b.entryIds);
        const entries = cards.filter((c) => ids.has(c.id));
        const totals: Record<string, number> = {};
        for (const c of entries)
          for (const [key, n] of Object.entries(valuation?.entries[c.id]?.values ?? {}))
            totals[key] = (totals[key] ?? 0) + n;
        return (
          <button
            key={b.id}
            className="block w-full text-left"
            onClick={() => open({ ...b, entryIds: entries.map((c) => c.id) })}
          >
            <span className="flex gap-4 p-4 items-center rounded-xl bg-card hover:bg-accent">
              <BookMarked size={30} style={{ color: palette[i % 3] }} />
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{b.name}</strong>
                <span className="tool-note">{entries.reduce((sum, c) => sum + c.qty, 0)} cards</span>
              </span>
              <span className="text-sm">{Object.keys(totals).length ? valueLabel(totals) : "—"}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
