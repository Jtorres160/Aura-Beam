"use client";
import { useState } from "react";
import { money } from "@/lib/magic/cards";
import { tradeTotal, type Offer } from "@/lib/magic/trade";
import { Picker } from "@/components/magic/picker";
import { Currency, useResource, type Rates } from "@/components/magic/shared";
export default function Trades() {
  const { data: rates } = useResource<Rates>("/api/magic/resources?view=rates");
  const [currency, display] = useState("USD");
  const [market, choose] = useState<"usd" | "eur">("usd");
  const [sides, set] = useState<Offer[][]>([[], []]);
  const [side, select] = useState(0);
  const [give, receive] = sides.map((rows) => tradeTotal(rows, currency, market, rates?.perEuro));
  const difference = give === null || receive === null ? null : Math.round((receive - give) * 100) / 100;
  function replace(i: number, rows: Offer[]) {
    set(sides.map((s, j) => (i === j ? rows : s)));
  }
  function update(i: number, j: number, o: Offer) {
    replace(
      i,
      sides[i].map((v, k) => (k === j ? o : v)).filter((v) => v.qty > 0),
    );
  }
  return (
    <div className="tool-page">
      <div className="flex justify-between items-center">
        <h1 className="tool-title">Trade calculator</h1>
        <button
          className="tool-choice"
          onClick={() => {
            if (confirm("Clear both sides?")) set([[], []]);
          }}
        >
          Clear
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <select
          className="tool-input"
          aria-label="Price source"
          value={market}
          onChange={(e) => choose(e.target.value as "usd" | "eur")}
        >
          <option value="usd">TCGplayer</option>
          <option value="eur">Cardmarket</option>
        </select>
        <Currency
          rates={rates}
          value={currency}
          onChange={(v) => {
            if (sides.flat().some((o) => o.custom)) {
              if (!confirm("Clear manual prices when switching currency?")) return;
              set(sides.map((rows) => rows.map((o) => ({ ...o, custom: "" }))));
            }
            display(v);
          }}
        />
      </div>
      <div className="tool-tabs">
        {["You give", "You receive"].map((label, i) => (
          <button key={i} aria-pressed={side === i} className="flex-col" onClick={() => select(i)}>
            {label}
            <b className="text-lg">{money(i ? receive : give, currency)}</b>
          </button>
        ))}
      </div>
      <p role="status" className="text-center font-semibold">
        {difference === null
          ? "Missing price or exchange rate. Enter a manual price."
          : difference === 0
            ? "Even trade"
            : money(Math.abs(difference), currency) + (difference > 0 ? " more received" : " more given")}
      </p>
      <div className="space-y-2">
        {sides[side].map((o, j) => (
          <div className="tool-panel flex flex-wrap gap-3 items-center" key={j}>
            <div className="flex-1 min-w-36">
              <b>{o.card.name}</b>
              <p className="tool-note">
                {o.card.set.toUpperCase()} #{o.card.number} ·{" "}
                {money(tradeTotal([o], currency, market, rates?.perEuro), currency)}
              </p>
            </div>
            <div className="flex gap-2 items-center">
              <button className="tool-choice" onClick={() => update(side, j, { ...o, qty: o.qty - 1 })}>
                −
              </button>
              {o.qty}
              <button className="tool-choice" onClick={() => update(side, j, { ...o, qty: o.qty + 1 })}>
                +
              </button>
            </div>
            <button
              className="tool-choice"
              aria-pressed={o.foil}
              onClick={() => update(side, j, { ...o, foil: !o.foil, custom: "" })}
            >
              Foil
            </button>
            <input
              type="number"
              min="0"
              step="0.01"
              className="tool-input w-36"
              placeholder={currency + " per copy"}
              aria-label="Manual unit price"
              value={o.custom}
              onChange={(e) => update(side, j, { ...o, custom: e.target.value })}
            />
          </div>
        ))}
      </div>
      <p className="tool-note">
        Add to the selected side. Enter a price per copy to override a quote. This comparison won’t change
        your collection.
      </p>
      <Picker
        action={side ? "Receive" : "Give"}
        select={(card) => replace(side, [...sides[side], { card, qty: 1, foil: false, custom: "" }])}
      />
    </div>
  );
}
