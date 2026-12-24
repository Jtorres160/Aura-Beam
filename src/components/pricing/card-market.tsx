"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { DisambiguationCandidate } from "@/types/card";
import {
  CONDITIONS, GRADERS, formatMoney,
  type PricingVariant, type CardPricing, type Condition, type Grader, type MarketQuote, type SalesSummary,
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
        {quote.stale && " · Stale, excluded from collection totals"}
      </summary>
      <p className="mt-1 break-words">{quote.match}</p>
      {quote.sourceUrl && <a href={quote.sourceUrl} target="_blank" rel="noreferrer" className="underline">View provider quote</a>}
    </details>
  );
}

function RealizedSales({ summary, currency }: { summary: SalesSummary; currency: string }) {
  return (
    <div className="space-y-1.5 [overflow-wrap:anywhere]">
      {summary.condition && <p className="text-xs">{CONDITIONS[summary.condition]}</p>}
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
      {summary.sourceUpdatedAt && <p className="text-xs text-muted-foreground">Provider read {date(summary.sourceUpdatedAt)}</p>}
    </div>
  );
}

function GradeValues({ quotes, sales, currency, compact, prior }: {
  prior: NonNullable<CardPricing["priorGrades"]>;
  quotes: MarketQuote[]; sales: SalesSummary[]; currency: string; compact: boolean;
}) {
  const [grader, setGrader] = useState<Grader>("PSA");
  const companies = GRADERS.filter((company) =>
    prior.some(item=>item.grader===company) || quotes.some((quote) => quote.grader === company) || sales.some((sale) => sale.grader === company));
  if (!companies.length) return <p className="tool-note">No graded quotes or sales matched this finish and currency.</p>;
  const company = companies.includes(grader) ? grader : companies[0];
  const grades = [...new Set([...quotes, ...sales, ...prior].flatMap((item) =>
    item.grader === company && item.grade ? [item.grade] : []))].sort((a,b)=>Number(b)-Number(a));
  return (
    <section className="space-y-3">
      <h3 className="font-serif text-lg">Graded values</h3>
      {quotes.some(item=>item.grader && item.source==="PokeInvest") &&
        <p className="text-xs text-muted-foreground">PokeInvest estimates use sales medians. Historical prices are excluded from collection totals.</p>}
      <details open={compact ? undefined : true} className="rounded-md border border-border p-3 sm:p-4">
        <summary className="cursor-pointer text-sm font-medium">Grade-by-grade prices</summary>
        {companies.length > 1 && (
          <div className="mt-3 flex gap-2" aria-label="Grading company">
            {companies.map((choice) => (
              <button type="button" key={choice} aria-pressed={company === choice} onClick={() => setGrader(choice)}
                className="rounded-md border border-border px-3 py-1.5 text-xs aria-pressed:border-brass/60 aria-pressed:bg-brass/10">{choice}</button>
            ))}
          </div>
        )}
        <div className="mt-2">
          <table className="w-full table-fixed text-left text-xs sm:text-sm">
            <thead className="text-muted-foreground">
              <tr><th scope="col" className="w-14 py-2 sm:w-16">Grade</th><th scope="col" className="py-2 pr-2">Market estimate</th><th scope="col" className="py-2">Realized sales</th></tr>
            </thead>
            <tbody>
              {grades.map((grade) => {
                const older = prior.find(item=>item.grader===company && item.grade===grade);
                const estimates = quotes.filter(item => item.grader === company && item.grade === grade);
                const realized = sales.filter((item) => item.grader === company && item.grade === grade);
                return (
                  <tr key={grade} className="border-t border-border align-top">
                    <th scope="row" className="py-2 pr-1 font-mono font-medium">{company} {grade}</th>
                    <td className="space-y-2 py-2 pr-3">
                      {estimates.length ? estimates.map((quote) => (
                        <div key={quote.source}><p className="font-medium tabular-nums">{formatMoney(quote.market, currency)}</p><QuoteSource quote={quote} /></div>
                      )) : older ? <div className="text-xs text-muted-foreground">Historical only<br/>{formatMoney(older.value,currency)}<br/>{date(older.at)}</div> : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="space-y-2 py-2">
                      {realized.length ? realized.map((summary) => <RealizedSales key={summary.source} summary={summary} currency={currency} />) :
                        <span className="text-muted-foreground">—</span>}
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

type MarketControls = {
  choice: string | null;
  choose: (id: string) => void;
  loading: boolean;
  confirm?: (variant: PricingVariant) => React.ReactNode;
};

function MarketData({ data, url, compact, salesDays, setSalesDays, choice, choose, loading, confirm }: MarketControls & {
  data: CardPricing; url: string; compact: boolean; salesDays: number; setSalesDays: (days: number) => void;
}) {
  const [selectedCurrency, setCurrency] = useState("USD");
  const [selectedCondition, setCondition] = useState<Condition | "">("");
  const [historyOpen, setHistoryOpen] = useState(!compact);
  const current = data.variants.find((option) => option.id === choice) ?? null;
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
      {loading && <p role="status" className="tool-note">Checking sales and grades…</p>}
      {!loading && data.unavailable && <p className="text-xs text-muted-foreground">Some sources are awaiting refresh or temporarily unavailable.</p>}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        {data.variants.length > 0 && (
          <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">
            Printing variant
            <select className={selectClass} value={current?.id ?? ""} onChange={(event) => choose(event.target.value)}>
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
      {current && confirm?.(current)}
      {current?.product && <p className="text-xs text-muted-foreground">
        <a className="underline" href="https://www.pokeinvest.io" target="_blank" rel="noreferrer">Prices by PokeInvest</a> · Sales reflect up to 50 recent listings per finish.
      </p>}
      {!current && (
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>{data.variants.length ? "Choose a printing variant to see its prices." : "No matched market listing for this printing."}</p>
          {data.identity.game === "YUGIOH" && <p>Artwork identified. Pricing requires a verified set, rarity and edition.</p>}
          {data.variants.length > 0 && <ul className="grid gap-1">
            {data.variants.map((option) => {
              const values = data.quotes.filter((quote) => quote.variant === option.id && !quote.grader && quote.market !== null && !quote.stale);
              const preview = values.find((quote) => quote.currency === "USD" && quote.condition === null) ??
                values.find((quote) => quote.currency === "USD" && quote.condition === "NM") ?? values[0];
              return <li key={option.id}><button type="button" className="w-full rounded border border-border px-2 py-1.5 text-left hover:bg-muted"
                onClick={() => choose(option.id)}>{option.label} · {preview ? `${formatMoney(preview.market, preview.currency)}${preview.condition ? ` (${preview.condition})` : ""} · ${preview.source}` : "No current quote"}</button></li>;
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
            <div className={rawQuotes.length>1 ? "grid gap-2 sm:grid-cols-2" : "grid gap-2"}>
              {rawQuotes.length ? rawQuotes.map((quote) => (
                <div key={quote.source} className="rounded-md border border-border p-3">
                  {quote.market !== null && <p className="font-serif text-2xl tabular-nums">{formatMoney(quote.market, currency)}</p>}
                  {quote.listingLow !== null && <p className="my-1 text-xs text-muted-foreground">Listing low {formatMoney(quote.listingLow, currency)}</p>}
                  <QuoteSource quote={quote} />
                  <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {[7, 30, 90].filter(d => quote.changes?.[d as 7 | 30 | 90] !== undefined).map((days) => {
                      const change = quote.changes?.[days as 7 | 30 | 90];
                      return <div key={days} className="flex gap-1"><dt>{days}d</dt><dd>{change === undefined ? "—" : `${change > 0 ? "+" : ""}${change.toFixed(1)}%`}</dd></div>;
                    })}
                  </dl>
                </div>
              )) : <p className="text-sm text-muted-foreground">No current quote for this condition.</p>}
            </div>
            <div className="rounded-md border border-border px-3 py-2 text-sm">
              <p className="mb-1 font-medium">Recent raw sales</p>
              {loading ? <p className="tool-note">Loading recent sales…</p> : rawSales.length ? rawSales.map((summary) => <RealizedSales key={summary.source} summary={summary} currency={currency} />) :
                <p className="text-xs text-muted-foreground">No sales matched this condition in the selected period. Check other conditions or dates.</p>}
            </div>
          </section>
          {!loading && <GradeValues prior={data.priorGrades?.filter(q=>q.variant===current.id && q.currency===currency) ?? []} quotes={quotes} sales={sales} currency={currency} compact={compact} />}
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
            {historyOpen && !loading && <PricingHistory key={`${current.id}:${currency}`} url={url} variant={current.id} currency={currency} />}
          </details>
        </>
      )}

    </div>
  );
}

export function CardMarket({ cardId, game, compact = false, onLoaded, preferredVariant, confirm, localFixture = false }: {
  cardId: string; game: string; compact?: boolean; onLoaded?: () => void; preferredVariant?: string; confirm?: MarketControls["confirm"]; localFixture?: boolean;
}) {
  const [selected, choose] = useState<string | null>(null);
  const [resolved, setResolved] = useState("");
  const [salesDays, setSalesDays] = useState(90);
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ data?: CardPricing; error?: string; status?: number } | null>(null);
  const url = pricingUrl(cardId, game);
  const options = answer?.data?.variants;
  const primary = options?.length === 1 && game !== "YUGIOH" ? options[0] : options?.find(v => v.product?.primary);
  const choice = selected ?? (options?.find(v => v.id === preferredVariant) ?? primary)?.id ?? null;
  const supplement = game === "POKEMON" && options?.find(v => v.id === choice)?.product ? choice : null;

  const requestUrl = url + "&salesDays=" + salesDays + (supplement ? "&variant=" + encodeURIComponent(supplement) : "");
  const loading = requestUrl !== resolved;
  useEffect(() => {
    if (localFixture) return;
    const controller = new AbortController();
    fetch(requestUrl, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!controller.signal.aborted) {
          if (supplement && !response.ok) {
            setAnswer(old => old?.data ? {data:{...old.data,unavailable:true}} : old);
            return;
          }
          setAnswer(response.ok ? { data: result.data } : { error: result.message, status: response.status });
          if (response.ok && (supplement || !result.data.variants.some((v:PricingVariant)=>v.product?.primary))) onLoaded?.();
        }
      })
      .catch(() => { if (!controller.signal.aborted) setAnswer(old => old?.data ? {data:{...old.data,unavailable:true}} : {error:"Pricing temporarily unavailable."}); })
      .finally(() => { if (!controller.signal.aborted) setResolved(requestUrl); });
    return () => controller.abort();
  }, [requestUrl, attempt, onLoaded, localFixture, supplement]);

  return (
    <section className={`rounded-lg border border-brass/35 bg-card text-card-foreground ${compact ? "p-3 sm:p-4" : "p-4 sm:p-6"}`}>
      <h2 className="mb-3 font-serif text-xl">Market overview</h2>
      {localFixture ? <p role="status" className="text-sm text-muted-foreground">Local sample. No live market quote or recorded price history.</p> :
        answer?.data ? <MarketData choice={choice} choose={choose} confirm={confirm} loading={loading} data={answer.data} url={url} compact={compact} salesDays={salesDays} setSalesDays={setSalesDays} /> :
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
