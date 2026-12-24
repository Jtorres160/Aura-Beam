"use client";
import { useEffect, useState } from "react";
import type { Binder, Deck } from "@/lib/magic/cards";
import { ECB_RATES_URL } from "@/lib/pricing/exchange";
export type Rates = { date: string; perEuro: Record<string, number> };
export function useResource<T>(url: string) {
  const [result, setResult] = useState<{ url: string; data?: T; error?: boolean }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    fetch(url, { signal: c.signal })
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((data) => {
        if (!c.signal.aborted) setResult({ url, data });
      })
      .catch(() => {
        if (!c.signal.aborted) setResult({ url, error: true });
      });
    return () => c.abort();
  }, [url, retry]);
  const current = result?.url === url ? result : null;
  return {
    data: current?.data,
    error: current?.error,
    reload: () => {
      setResult(undefined);
      setRetry((r) => r + 1);
    },
  };
}
export function useLibrary() {
  const result = useResource<{ decks: Deck[]; binders: Binder[] }>("/api/library");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save<T extends Deck | Binder>(item: T, remove = false): Promise<T | undefined> {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...item, kind: "cards" in item ? "deck" : "binder", remove }),
      });
      const json = await r.json();
      if (!r.ok) {
        setMessage(json.error ?? "Could not save. Try again.");
        return;
      }
      result.reload();
      return json;
    } catch {
      setMessage("Save unconfirmed. Check your connection and reload.");
    } finally {
      setBusy(false);
    }
  }
  return {
    ...result,
    busy,
    save,
    notice: (
      <>
        {result.error && (
          <button className="tool-choice" onClick={result.reload}>
            Unable to load lists · Retry
          </button>
        )}
        {message && <p role="alert">{message}</p>}
      </>
    ),
  };
}
export function Currency({
  rates,
  value,
  onChange,
}: {
  rates?: Rates;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <select
        className="tool-input"
        aria-label="Display currency"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {Object.keys(rates?.perEuro ?? { USD: 1 })
          .sort()
          .map((key) => (
            <option key={key}>{key}</option>
          ))}
      </select>
      <span className="tool-note">
        {rates ? (
          <a href={ECB_RATES_URL} target="_blank" rel="noreferrer">
            ECB rates · {rates.date}
          </a>
        ) : (
          "Conversion requires current ECB rates"
        )}
      </span>
    </div>
  );
}
