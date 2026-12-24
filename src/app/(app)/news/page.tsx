"use client";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useResource } from "@/components/magic/shared";
import { feeds, type Article } from "@/lib/magic/feeds";
export default function News() {
  const { data, error, reload } = useResource<Article[]>("/api/magic/resources?view=news");
  const [source, filter] = useState("");
  return (
    <div className="tool-page">
      <div className="flex justify-between items-center">
        <h1 className="tool-title">Magic news</h1>
        <select
          className="tool-input"
          aria-label="News source"
          value={source}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All sources</option>
          {Object.keys(feeds).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      {error ? (
        <button className="tool-choice" onClick={reload}>
          News unavailable · Retry
        </button>
      ) : !data ? (
        <p>Loading news…</p>
      ) : (
        <>
          {Object.keys(feeds)
            .filter((k) => (!source || source === k) && !data.some((a) => a.source === k))
            .map((k) => (
              <p key={k}>{k} is temporarily unavailable.</p>
            ))}
          <div className="divide-y rounded-xl bg-card">
            {data
              .filter((a) => !source || a.source === source)
              .map((a) => (
                <a
                  className="flex justify-between items-center p-4 gap-3 hover:bg-accent"
                  href={a.url}
                  key={a.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <div>
                    <span className="text-xs text-brass">
                      {a.source} · {new Date(a.date).toLocaleDateString()}
                    </span>
                    <h3 className="font-semibold">{a.title}</h3>
                  </div>
                  <ArrowUpRight size={18} className="shrink-0" />
                </a>
              ))}
          </div>
        </>
      )}
    </div>
  );
}
