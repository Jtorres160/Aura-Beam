"use client";
import Image from "next/image";
import { useState, useEffect, useRef } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import {
  colors,
  defaults,
  languages,
  matches,
  money,
  rarities,
  types,
  searchQuery,
  type Filters,
  type Printing,
} from "@/lib/magic/cards";
import { useSearchUrl } from "@/hooks/use-search-url";
import { useDebounce } from "@/hooks/use-debounce";

const storageKey = "aura-magic-prints-v1";
function recent(): Printing[] {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  } catch {
    return [];
  }
}
function remember(cards: Printing[]) {
  try {
    const unique = new Map([...cards, ...recent()].map((c) => [c.id, c]));
    for (const c of cards) unique.set(c.id, c);
    localStorage.setItem(storageKey, JSON.stringify([...unique.values()].slice(0, 1000)));
    return true;
  } catch {
    return false;
  }
}
export function Picker({
  select,
  action = "View prices",
  disabled = false,
  searchParams,
}: {
  select: (c: Printing) => void;
  action?: string;
  disabled?: boolean;
  searchParams?: URLSearchParams;
}) {
  const [filters, set] = useState(() => {
    if (!searchParams) return defaults;
    const initial = { ...defaults };
    for (const key of Object.keys(initial) as (keyof Filters)[]) {
      initial[key] = searchParams.get(key) ?? initial[key];
    }
    return searchQuery(initial) || initial.lang !== "en" ? initial : defaults;
  });
  const [expanded, toggle] = useState(Boolean(filters.color || filters.type || filters.set || filters.rarity));
  const [offline, local] = useState(searchParams?.get("offline") === "1");
  const [page, go] = useState(() => {
    const n = Number(searchParams?.get("page"));
    return Number.isInteger(n) && n > 0 && n <= 1000 ? n : 1;
  });
  const [cards, show] = useState<Printing[]>([]);
  const [more, next] = useState(false);
  const [note, say] = useState("");
  const [busy, wait] = useState(false);
  const worker = useRef<Worker | null>(null);
  const [downloading, working] = useState(false);
  const [progress, report] = useState("");
  const [retry, refresh] = useState(0);
  const syncUrl = useSearchUrl();
  const f = useDebounce(filters, offline ? 60 : 200);
  const rememberSearch = Boolean(searchParams);
  useEffect(() => {
    if (!rememberSearch) return;
    const params = new URLSearchParams();
    for (const key of Object.keys(f) as (keyof Filters)[]) {
      if (f[key] !== defaults[key]) params.set(key, f[key]);
    }
    if (offline) params.set("offline", "1");
    if (page > 1) params.set("page", String(page));
    syncUrl(params);
  }, [f, page, offline, rememberSearch, syncUrl]);
  useEffect(() => {
    if (!offline) return;
    const client = new Worker("/magic-index.js");
    worker.current = client;
    client.onerror = () => {
      working(false);
      report("Offline catalog unavailable in this browser.");
    };
    return () => {
      client.terminate();
      worker.current = null;
    };
  }, [offline]);
  async function download() {
    working(true);
    report("Downloading catalog…");
    try {
      if ("serviceWorker" in navigator)
        await navigator.serviceWorker.register("/magic-worker.js", { scope: "/search" });
      worker.current?.postMessage({ download: true });
    } catch {
      working(false);
      report("Offline installation failed. Check your browser settings.");
    }
  }
  function change(key: keyof Filters, value: string) {
    set({ ...filters, [key]: value });
    go(1);
  }
  useEffect(() => {
    const controller = new AbortController();
    async function run() {
      next(false);
      show([]);
      wait(false);
      say("");
      const cached = () => recent().filter((c) => matches(c, f));
      if (offline) {
        const localCards = cached();
        show(localCards);
        say("Recent printings on this device · Saved prices may be outdated.");
        const client = worker.current;
        if (!client) return;
        client.onmessage = ({ data }) => {
          if (controller.signal.aborted) return;
          if (data.progress) {
            report("Indexing " + data.progress.toLocaleString() + " cards…");
            return;
          }
          if (data.failed) {
            working(false);
            report("Catalog unavailable. Check your connection and device storage.");
            return;
          }
          if (data.saved) {
            working(false);
            report("Catalog saved");
            refresh((v) => v + 1);
            return;
          }
          if (data.seq !== JSON.stringify(f) || !data.total) return;
          const combined = new Map<string, Printing>();
          for (const card of [...data.cards, ...localCards]) combined.set(card.id, card);
          show([...combined.values()]);
          say(
            data.total.toLocaleString() +
              " cards downloaded " +
              data.date +
              " · " +
              (data.found > 175 ? "First 175 catalog matches and recent results. " : "") +
              "Saved prices may be outdated.",
          );
        };
        client.postMessage({ filters: f, seq: JSON.stringify(f) });
        return;
      }
      if (!searchQuery(f)) {
        say(f.set || f.q ? "Check the name and set code." : "Search by card name or choose a filter.");
        return;
      }
      wait(true);
      try {
        const res = await fetch("/api/magic/search?" + new URLSearchParams({ ...f, page: String(page) }), {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error();
        const json: { cards: Printing[]; more: boolean } = await res.json();
        if (controller.signal.aborted) return;
        const ordered = json.cards.sort(
          (a, b) =>
            Number(b.printed.toLowerCase() === f.q.toLowerCase()) -
            Number(a.printed.toLowerCase() === f.q.toLowerCase()),
        );
        show(ordered);
        next(json.more);
        say(
          !ordered.length
            ? "No matching printings."
            : remember(ordered)
              ? ""
              : "Device storage unavailable. These results won’t be saved.",
        );
      } catch {
        if (!controller.signal.aborted) {
          show(cached());
          say("Live search unavailable. Showing saved matches only.");
        }
      } finally {
        if (!controller.signal.aborted) wait(false);
      }
    }
    void run();
    return () => controller.abort();
  }, [f, page, offline, retry]);
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <label className="tool-input flex flex-1 gap-2 items-center">
          <Search size={18} className="shrink-0 text-muted-foreground" />
          <input
            type="search"
            aria-label="Magic card name"
            placeholder="Search Magic cards"
            maxLength={100}
            className="min-w-0 flex-1 outline-none"
            value={filters.q}
            onChange={(e) => change("q", e.target.value)}
          />
        </label>
        <button
          aria-label="Filters"
          className="tool-choice"
          aria-pressed={expanded}
          onClick={() => toggle(!expanded)}
        >
          <SlidersHorizontal size={17} />
        </button>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <select
          aria-label="Language"
          className="tool-input"
          value={filters.lang}
          onChange={(e) => change("lang", e.target.value)}
        >
          {Object.entries(languages).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button
          className="tool-choice"
          disabled={downloading}
          aria-pressed={offline}
          onClick={() => {
            local(!offline);
            go(1);
          }}
        >
          Offline
        </button>
        {filters !== defaults && (
          <button
            className="text-brass text-sm"
            onClick={() => {
              set(defaults);
              go(1);
            }}
          >
            Reset
          </button>
        )}
      </div>
      {offline && (
        <div className="tool-panel space-y-2">
          <p className="tool-note">
            Search recent printings or download one printing per Magic card from Scryfall. Reopen /search
            offline for the text catalog. Artwork requires a connection.
          </p>
          <button className="tool-action" disabled={downloading} onClick={download}>
            Download catalog (~26 MB)
          </button>
          <p role="status" className="tool-note">
            {progress}
          </p>
        </div>
      )}
      {expanded && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(["type", "color", "rarity"] as const).map((key) => (
            <select
              key={key}
              aria-label={key}
              value={filters[key]}
              onChange={(e) => change(key, e.target.value)}
              className="tool-input capitalize"
            >
              <option value="">Any {key}</option>
              {Object.entries(
                key === "color"
                  ? colors
                  : Object.fromEntries((key === "type" ? types : rarities).map((t) => [t, t])),
              ).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          ))}
          <input
            aria-label="Set code"
            placeholder="Set code"
            className="tool-input"
            maxLength={8}
            value={filters.set}
            onChange={(e) => change("set", e.target.value.trim())}
          />
        </div>
      )}
      {busy || filters !== f ? (
        <p role="status" className="tool-note">
          Searching printings…
        </p>
      ) : (
        <div className="tool-note" role="status">
          {note}{" "}
          {note.startsWith("Live") && (
            <button className="text-brass" onClick={() => refresh((n) => n + 1)}>
              Retry
            </button>
          )}{" "}
          {offline && cards.length + " shown"}
        </div>
      )}
      {!offline && filters === defaults && action === "View prices" && (
        <div className="tool-panel">
          <h2 className="text-lg font-semibold mb-2">Try a search</h2>
          <div className="flex flex-wrap gap-2">
            {["Lightning Bolt", "Birds of Paradise", "Counterspell", "Serra Angel"].map((name) => (
              <button key={name} className="tool-choice" onClick={() => change("q", name)}>
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div
        className="max-h-[58svh] overflow-y-auto divide-y divide-border rounded-xl bg-card custom-scrollbar"
        key={JSON.stringify([f, page, offline])}
      >
        {filters === f && cards.map((card) => (
          <button
            type="button"
            key={card.id}
            disabled={disabled || filters !== f}
            onClick={() => select(card)}
            className="w-full flex items-center gap-3 p-3 text-left hover:bg-accent disabled:opacity-60"
          >
            {card.image && (
              <Image
                unoptimized
                width={488}
                height={680}
                onError={(e) => (e.currentTarget.hidden = true)}
                loading="lazy"
                src={card.image}
                alt=""
                className="w-12 rounded aspect-[63/88]"
              />
            )}
            <span className="flex-1 min-w-0">
              <strong className="block">{card.printed}</strong>
              {card.printed !== card.name && <span className="text-sm">{card.name} · </span>}
              <span className="text-xs text-muted-foreground">
                {card.set.toUpperCase()} #{card.number} · {card.type} · {card.rarity}
              </span>
            </span>
            <span className="text-right text-sm">
              <b className="block">{money(card.usd)}</b>
              <span className="text-xs text-brass">{action}</span>
            </span>
          </button>
        ))}
      </div>
      {(more || page > 1) && (
        <div className="flex gap-3 items-center">
          <button className="tool-choice" disabled={page === 1} onClick={() => go(page - 1)}>
            Previous
          </button>
          {page}
          <button className="tool-choice" disabled={!more} onClick={() => go(page + 1)}>
            Next
          </button>
        </div>
      )}
      <p className="tool-note text-xs">
        Scryfall · Regular USD prices. Offline search includes up to 1,000 recent printings and the optional
        download.
      </p>
    </div>
  );
}
