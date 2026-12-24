"use client";

import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CONDITIONS, DAY, formatMoney, type HistorySeries } from "@/lib/pricing/model";

const ranges = [["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "1 year"], ["all", "All"]] as const;
const colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
type Interval = "daily" | "weekly" | "monthly";

function bucket(at: number, interval: Interval) {
  const date = new Date(at);
  if (interval === "monthly") date.setUTCDate(1);
  if (interval === "weekly") date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function seriesName(series: HistorySeries) {
  const label = series.grader ? `${series.grader} ${series.grade}` : series.condition ? CONDITIONS[series.condition] : "Raw";
  return `${label} · ${series.source}`;
}

function chartRows(series: HistorySeries[], interval: Interval, range: string) {
  const data = new Map<string, Record<string, string | number>>();
  for (const line of series) {
    for (const point of line.points) {
      const date = bucket(Date.parse(point.at), interval);
      const row = data.get(date) ?? { date };
      row[line.id] = point.value;
      data.set(date, row);
    }
  }
  if (!data.size) return [];
  const dates = [...data.keys()].sort();
  const first = range === "all" ? dates[0] : bucket(Date.now() - Number(range) * DAY, interval);
  const last = bucket(Date.now(), interval);
  const result: Record<string, string | number>[] = [];
  for (const day = new Date(first); day.toISOString().slice(0, 10) <= last;) {
    const date = day.toISOString().slice(0, 10);
    result.push(data.get(date) ?? { date });
    if (interval === "monthly") day.setUTCMonth(day.getUTCMonth() + 1);
    else day.setUTCDate(day.getUTCDate() + (interval === "weekly" ? 7 : 1));
  }
  return result;
}

export function PricingHistory({ url, variant, currency }: { url: string; variant: string; currency: string }) {
  const [range, setRange] = useState<string>("30");
  const [interval, setInterval] = useState<Interval>("daily");
  const [series, setSeries] = useState<HistorySeries[]>([]);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    const request = new AbortController();
    fetch(`${url}&range=${range}&variant=${encodeURIComponent(variant)}`, { signal: request.signal })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(({ data }) => { setSeries(data); setState("ready"); })
      .catch(() => { if (!request.signal.aborted) setState("failed"); });
    return () => request.abort();
  }, [range, url, variant]);

  const available = series.filter((line) => line.variant === variant && line.currency === currency);
  available.sort((a,b) => b.points.length - a.points.length);
  const defaults = [
    available.find((line) => !line.grader && (line.condition === "NM" || line.condition === null)) ?? available.find((line) => !line.grader),
    available.find((line) => line.grader === "PSA" && line.grade === "10"),
    available.find((line) => line.grader === "PSA" && line.grade === "9"),
  ].filter((line): line is HistorySeries => line !== undefined);
  const activeIds = selected ?? (defaults.length ? defaults : available.slice(0, 1)).map((line) => line.id);
  const active = available.filter((line) => activeIds.includes(line.id));
  const rows = chartRows(active, interval, range);
  const records = useMemo(() => new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", timeZone: "UTC",
  }), []);
  const shortDate = (date: string) => records.format(new Date(date));

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {ranges.map(([value, label]) => (
          <button type="button" key={value} aria-pressed={range === value}
            className="rounded-md border border-border px-2.5 py-1.5 text-xs aria-pressed:border-brass/60 aria-pressed:bg-brass/10"
            onClick={() => {
              if (range !== value) { setState("loading"); setRange(value); }
            }}>{label}</button>
        ))}
        <select aria-label="History interval" value={interval} className="rounded-md border border-border bg-background px-2 py-1.5 text-xs"
          onChange={(event) => setInterval(event.target.value as Interval)}>
          <option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
        </select>
      </div>
      {state === "loading" && <div className="shimmer h-48 rounded-md border border-border" role="status" aria-label="Loading price history" />}
      {state === "failed" && <p role="status" className="text-sm text-muted-foreground">Price history is temporarily unavailable.</p>}
      {state === "ready" && !available.length && <p className="text-sm text-muted-foreground">No prices were recorded in this period. Try a longer range.</p>}
      {state === "ready" && available.length > 0 && (
        <>
          {available.some(line => line.source === "PokeInvest") && <p className="text-xs text-muted-foreground">PokeInvest history uses a sales median or the last sale for thinly traded cards. Dates are price observations.</p>}
          <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
            <legend className="mb-2 text-xs text-muted-foreground">Compare up to five series</legend>
            {available.map((line) => (
              <label key={line.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" checked={activeIds.includes(line.id)}
                  disabled={!activeIds.includes(line.id) && active.length >= colors.length}
                  onChange={(event) => setSelected(event.target.checked ? [...active.map((item) => item.id), line.id] : activeIds.filter((id) => id !== line.id))} />
                {seriesName(line)}
              </label>
            ))}
          </fieldset>
          {rows.length > 0 ? (
            <>
              <div className="h-64 min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width:300,height:256}}>
                  <LineChart data={rows} margin={{ top: 12, right: 15, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={22} tick={{ fontSize: 10 }} />
                    <YAxis width={48} tick={{ fontSize: 10 }} tickFormatter={(value) => Intl.NumberFormat(undefined, { notation: "compact" }).format(value)} />
                    <Tooltip formatter={(value, name) => [typeof value === "number" ? formatMoney(value, currency) : "—", name]}
                      contentStyle={{ background: "var(--popover)", borderColor: "var(--border)", color: "var(--popover-foreground)", fontSize: 12 }} />
                    {active.map((line, index) => (
                      <Line key={line.id} name={seriesName(line)} dataKey={(row) => row[line.id]}
                        stroke={colors[index]} dot={{ r: 2 }} isAnimationActive={false} connectNulls={false} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="text-xs text-muted-foreground">
                {interval === "daily" ? "Daily market observations" : `Last observed quote in each ${interval === "weekly" ? "week" : "month"}`} · {currency}
              </p>
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">Recorded values</summary>
                <div className="mt-2 max-h-72 overflow-auto">
                  <table className="w-full text-left">
                    <thead><tr><th scope="col" className="p-2">Date</th>{active.map((line) => <th scope="col" key={line.id} className="p-2">{seriesName(line)}</th>)}</tr></thead>
                    <tbody>{[...rows].reverse().filter((row) => Object.keys(row).length > 1).map((row) => (
                      <tr key={row.date} className="border-t border-border">
                        <td className="p-2">{row.date}</td>
                        {active.map((line) => <td key={line.id} className="p-2">{typeof row[line.id] === "number" ? formatMoney(row[line.id] as number, currency) : "—"}</td>)}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </details>
            </>
          ) : <p className="text-sm text-muted-foreground">Select a series to chart.</p>}
        </>
      )}
    </div>
  );
}
