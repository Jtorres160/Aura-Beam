"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  CONDITIONS, GRADERS, HALF_GRADES, NO_DATA, formatMoney, variantLabel,
  type Condition, type Grader, type HoldingLot, type PricingVariant,
} from "@/lib/pricing/model";
import type { LineValuation } from "@/lib/pricing/valuation";
import { pricingUrl } from "./card-market";

export type HoldingRecord = {
  id: string;
  cardId: string;
  game: string;
  quantity: number;
  pricingRevision: number;
  pricingLots: HoldingLot[];
  condition?: string | null;
};

type DraftLot = HoldingLot & { key: string };
const fields = "min-h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground";

export function valueLabel(values: Record<string, number> | undefined) {
  const entries = Object.entries(values ?? {});
  return entries.length ? entries.map(([currency, amount]) => formatMoney(amount, currency)).join(" · ") : NO_DATA;
}

export function holdingLabel(line?: LineValuation) {
  if (line?.pricedCopies) return valueLabel(line.values);
  const range = line?.finishRange;
  if (range) {
    const low = formatMoney(range.low,range.currency);
    const high = range.high === range.low ? "" : " – " + formatMoney(range.high,range.currency);
    return low + high + " per card · Confirm printing";
  }
  return line?.lots.some(({lot}) => !lot.variant) ? "Confirm printing" : "Quote unavailable";
}

export function ConfirmFinish({ holding, variant, onSaved }: {
  holding: HoldingRecord; variant: PricingVariant; onSaved: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (holding.quantity !== 1 || holding.pricingLots.length || holding.condition) return null;
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/collections/valuation", {
        method:"PATCH", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:holding.id,revision:holding.pricingRevision,quantity:1,
          lots:[{quantity:1,variant:variant.id,condition:null,grader:null,grade:null,certification:null}]}),
      });
      if (!response.ok) {
        setError(response.status === 409 ? "Your collection changed. Reload before confirming." : "Could not save this finish. Try again.");
        return;
      }
      await onSaved();
    } catch {
      setError("Reload your collection to check whether the change was saved.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg bg-brass/10 p-3 text-sm space-y-2">
      <p>Choose the finish you own above. Confirm it to value your ungraded copy. For a graded card, use Edit holdings.</p>
      <button className="tool-action" disabled={busy} onClick={confirm}>{busy ? "Saving…" : "Confirm " + variant.label}</button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function HoldingEditor({ holding, onSaved }: { holding: HoldingRecord; onSaved: () => void | Promise<void> }) {
  const [variants, setVariants] = useState<PricingVariant[]>([]);
  const [lots, setLots] = useState<DraftLot[]>(() => holding.quantity === 1 && !holding.pricingLots.length && !holding.condition ?
    [{ key:"single",quantity:1,variant:"",condition:null,grader:null,grade:null,certification:null }] :
    holding.pricingLots.map((lot, index) => ({ ...lot, key: String(index) })));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const remaining = holding.quantity - lots.reduce((total, lot) => total + lot.quantity, 0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(pricingUrl(holding.cardId, holding.game), { signal: controller.signal })
      .then(async (response) => response.ok ? response.json() : null)
      .then((result) => { if (result && !controller.signal.aborted) setVariants(result.data.variants); })
      .catch(() => { /* Holdings can still be edited when the market is unavailable. */ });
    return () => controller.abort();
  }, [holding.cardId, holding.game]);

  function edit(key: string, patch: Partial<HoldingLot>) {
    setLots((current) => current.map((lot) => lot.key === key ? { ...lot, ...patch } : lot));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/collections/valuation", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: holding.id, quantity: holding.quantity, revision: holding.pricingRevision, lots }),
      });
      if (!response.ok) {
        setError((await response.json()).message ?? "Could not save changes.");
        setStale(response.status === 409);
      } else {
        await onSaved();
      }
    } catch {
      setError("Could not save changes. Reload the holding to check its current details.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={save}>
      <p className="text-xs text-muted-foreground">
        {remaining >= 0 ? `${remaining} of ${holding.quantity} copies without recorded details` : "Recorded copies exceed the quantity owned."}
      </p>
      {lots.map((lot, i) => {
        const grades = lot.grader === "PSA" ? HALF_GRADES.filter((grade) => grade !== "9.5") : HALF_GRADES;
        return (
          <fieldset key={lot.key} disabled={saving} className="grid grid-cols-1 gap-2 rounded-md border border-border p-3 sm:grid-cols-2">
            <legend className="px-1 text-xs text-muted-foreground">Group {i + 1}</legend>
            <label className="grid gap-1 text-xs text-muted-foreground">Printing variant
              <select value={lot.variant} className={fields} onChange={(event) => edit(lot.key, { variant: event.target.value })}>
                <option value="">Unconfirmed</option>
                {lot.variant && !variants.some((item) => item.id === lot.variant) && <option value={lot.variant}>{variantLabel(lot.variant)}</option>}
                {variants.map((item) => <option key={item.id} value={item.id}>{item.label} · {item.language.toUpperCase()}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">Quantity
              <input type="number" className={fields} required min={1} max={lot.certification ? 1 : Math.min(holding.quantity, 1_000_000)} value={lot.quantity || ""}
                onChange={(event) => edit(lot.key, { quantity: Number(event.target.value) })} />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">Grading company
              <select className={fields} value={lot.grader ?? ""} onChange={(event) => {
                const grader = event.target.value as Grader | "";
                edit(lot.key, { grader: grader || null, grade: null, condition: null, certification: null });
              }}>
                <option value="">Raw / ungraded</option>
                {GRADERS.map((grader) => <option key={grader}>{grader}</option>)}
              </select>
            </label>
            {lot.grader ? (
              <>
                <label className="grid gap-1 text-xs text-muted-foreground">Grade
                  <select className={fields} required value={lot.grade ?? ""} onChange={(event) => edit(lot.key, { grade: event.target.value })}>
                    <option value="">Select a grade</option>
                    {grades.map((grade) => <option key={grade}>{grade}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground sm:col-span-2">Certification number (optional, single copy)
                  <input className={fields} value={lot.certification ?? ""} maxLength={40}
                    pattern="[A-Za-z0-9\-]{3,40}" disabled={lot.quantity !== 1}
                    onChange={(event) => edit(lot.key, { certification: event.target.value || null })} />
                  <span>Certification numbers are saved as collector records.</span>
                </label>
              </>
            ) : <label className="grid gap-1 text-xs text-muted-foreground">Raw condition
              <select className={fields} value={lot.condition ?? ""} onChange={(event) => edit(lot.key, { condition: event.target.value as Condition || null })}>
                <option value="">Unspecified</option>
                {Object.entries(CONDITIONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>}
            <Button type="button" variant="ghost" size="sm" className="justify-self-start"
              onClick={() => setLots((current) => current.filter((item) => item.key !== lot.key))}>Remove group</Button>
          </fieldset>
        );
      })}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={remaining <= 0 || lots.length >= 40 || saving} onClick={() =>
          setLots((current) => [...current, { key: crypto.randomUUID(), quantity: 1, variant: "",
            condition: null, grader: null, grade: null, certification: null }])}>Record copies</Button>
        <Button type="submit" size="sm" disabled={remaining < 0 || saving || stale}>{saving ? "Saving…" : "Save details"}</Button>
        {stale && <Button type="button" size="sm" variant="outline" onClick={() => void onSaved()}>Reload holding</Button>}
      </div>
    </form>
  );
}

export function HoldingValuation({ line }: { line: LineValuation }) {
  return (
    <ul className="divide-y divide-border text-sm">
      {line.lots.map(({ lot, estimates }, index) => (
        <li key={index} className="space-y-1 py-2">
          <p>{lot.quantity}× · {lot.variant ? variantLabel(lot.variant) : "Printing unconfirmed"} · {lot.grader ? `${lot.grader} ${lot.grade} · ${lot.verifiedAt ? "Independently verified" : "Self-reported"}` : lot.condition ? CONDITIONS[lot.condition] : "Raw · Unspecified condition"}</p>
          {estimates.length ? estimates.map((quote) => <p key={quote.currency} className="text-xs text-muted-foreground">
            {formatMoney(quote.market, quote.currency)} each · {formatMoney(quote.market! * lot.quantity, quote.currency)} contribution · {quote.source}
          </p>) : <p className="text-xs text-muted-foreground">{!lot.variant ? "Confirm your printing to include it in the collection total." : lot.grader ? "No current estimate for this grade and printing." : "No current quote matches this finish and condition."}</p>}
        </li>
      ))}
    </ul>
  );
}
