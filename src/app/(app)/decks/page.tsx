"use client";
import Image from "next/image";
import { useState, useEffect } from "react";
import { Layers, Plus, ChevronLeft, ChartColumn, FlaskConical } from "lucide-react";
import { statistics, type Deck, type Line, count, line } from "@/lib/magic/cards";
import { useLibrary } from "@/components/magic/shared";
import { Picker } from "@/components/magic/picker";
import { Charts, Playtest } from "@/components/magic/playtest";
export default function Decks() {
  const library = useLibrary();
  const [deck, edit] = useState<Deck>();
  const [tab, select] = useState("Cards");
  const [dirty, mark] = useState(false);
  const [adding, toggle] = useState(false);
  const [filter, search] = useState("");
  const [rename, naming] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function open(d?: Deck) {
    edit(d);
    select("Cards");
    toggle(false);
    mark(false);
    naming(!d?.id);
  }
  function draft(d: Deck) {
    edit(d);
    mark(true);
  }
  if (!deck)
    return (
      <div className="tool-page">
        <div className="flex justify-between items-center">
          <h1 className="tool-title">Decks</h1>
          <button
            className="tool-action"
            onClick={() => open({ name: "", cards: [], format: "Commander", id: "", updatedAt: "" })}
          >
            <Plus size={16} /> New deck
          </button>
        </div>
        {library.notice}
        <input
          type="search"
          className="tool-input w-full"
          placeholder="Search decks"
          aria-label="Search decks"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        {library.data?.decks.length === 0 && (
          <section className="tool-panel text-center !py-14 space-y-3">
            <Layers className="mx-auto text-brass" size={35} />
            <h2 className="font-bold text-lg">Build your first Magic deck</h2>
            <p className="tool-note">Add any printing, review the mana curve and draw an opening hand.</p>
          </section>
        )}
        <div className="grid gap-3">
          {library.data?.decks
            .filter((d) => d.name.toLowerCase().includes(filter.trim().toLowerCase()))
            .map((d) => (
              <button key={d.id} className="text-left" onClick={() => open(d)}>
                <span className="flex items-center gap-4 rounded-xl bg-card p-4 hover:bg-accent">
                  <span className="flex gap-1 shrink-0 items-end h-12 w-14" aria-hidden="true">
                    {statistics(d.cards).curve.map((n, i, curve) => (
                      <i
                        key={i}
                        className="flex-1 bg-brass rounded-t"
                        style={{ height: 5 + (95 * n) / Math.max(...curve, 1) + "%" }}
                      />
                    ))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-lg">{d.name}</strong>
                    <span className="tool-note">
                      {d.format} · {count(d.cards)} cards
                    </span>
                  </span>
                  <span className="text-brass">Open →</span>
                </span>
              </button>
            ))}
        </div>
      </div>
    );
  async function persist(d: Deck, remove = false) {
    const result = await library.save(d, remove);
    if (result) {
      if (remove) open();
      else {
        edit(result);
        mark(false);
        naming(false);
      }
    }
  }
  function adjust(d: Deck, c: Line, delta: number) {
    const existing = d.cards.find((v) => v.id === c.id);
    const cards = existing
      ? d.cards.map((v) => (v.id === c.id ? { ...v, qty: v.qty + delta } : v)).filter((v) => v.qty > 0)
      : [...d.cards, c];
    draft({ ...d, cards });
  }
  const total = count(deck.cards);
  return (
    <div className="tool-page">
      <div className="flex justify-between items-center gap-2">
        <button
          className="tool-choice"
          disabled={library.busy}
          onClick={() => {
            if (!dirty || confirm("Discard unsaved changes?")) open();
          }}
        >
          <ChevronLeft size={16} />
          Decks
        </button>
        <span className="tool-note">{dirty ? "Unsaved" : deck.id ? "Saved" : ""}</span>
        <button
          className="tool-action"
          disabled={!deck.name.trim() || library.busy || !dirty}
          onClick={() => persist(deck)}
        >
          {library.busy ? "Saving…" : "Save deck"}
        </button>
      </div>
      {library.notice}
      <fieldset disabled={library.busy} className="space-y-4 min-w-0">
        {rename ? (
          <div className="flex flex-wrap gap-2">
            <input
              className="tool-input flex-1"
              maxLength={80}
              aria-label="Deck name"
              placeholder="Deck name"
              value={deck.name}
              onChange={(e) => draft({ ...deck, name: e.target.value })}
            />
            <select
              className="tool-input"
              aria-label="Format"
              value={deck.format}
              onChange={(e) => draft({ ...deck, format: e.target.value })}
            >
              {[
                "Commander",
                "Standard",
                "Modern",
                "Pioneer",
                "Pauper",
                "Legacy",
                "Vintage",
                "Limited",
                "Casual",
              ].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex gap-3 justify-between items-center">
            <h1 className="tool-title break-all">{deck.name}</h1>
            <button className="text-sm text-brass" onClick={() => naming(true)}>
              Edit
            </button>
          </div>
        )}
        <p className="tool-note">
          {deck.format} · {total} cards · {deck.cards.length} printings
        </p>
        <div className="tool-tabs">
          {[
            { label: "Cards", Icon: Layers },
            { label: "Charts", Icon: ChartColumn },
            { label: "Test", Icon: FlaskConical },
          ].map(({ label, Icon }) => (
            <button key={label} aria-pressed={tab === label} onClick={() => select(label)}>
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        {tab === "Cards" ? (
          <>
            <button className="tool-choice w-full" aria-pressed={adding} onClick={() => toggle(!adding)}>
              {adding ? "Done adding" : "+ Add cards"}
            </button>
            {adding && <Picker action="Add copy" select={(card) => adjust(deck, line(card), 1)} />}
            <div className="rounded-xl bg-card divide-y">
              {deck.cards.map((c) => (
                <div key={c.id} className="flex items-center gap-2 p-3">
                  {c.image && (
                    <Image
                      unoptimized
                      width={488}
                      height={680}
                      src={c.image}
                      alt=""
                      className="w-10 rounded"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <b>{c.name}</b>
                    <p className="text-xs text-muted-foreground">
                      {c.set.toUpperCase()} #{c.number} · {c.cost}
                    </p>
                  </div>
                  <button
                    className="tool-choice"
                    aria-label={"Remove " + c.name}
                    onClick={() => adjust(deck, c, -1)}
                  >
                    −
                  </button>
                  {c.qty}
                  <button
                    className="tool-choice"
                    aria-label={"Add " + c.name}
                    onClick={() => adjust(deck, c, 1)}
                  >
                    +
                  </button>
                </div>
              ))}
            </div>
            {deck.id && (
              <button
                className="text-sm text-destructive"
                onClick={() => {
                  if (confirm("Delete this deck?")) void persist(deck, true);
                }}
              >
                Delete deck
              </button>
            )}
          </>
        ) : !total ? (
          <p>Add cards first.</p>
        ) : tab === "Charts" ? (
          <Charts cards={deck.cards} />
        ) : (
          <Playtest cards={deck.cards} commander={deck.format === "Commander"} />
        )}
      </fieldset>
    </div>
  );
}
