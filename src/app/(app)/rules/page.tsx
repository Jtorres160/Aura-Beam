"use client";
import { useState } from "react";
import { rulesSite } from "@/lib/magic/feeds";
import { useResource } from "@/components/magic/shared";
export default function Rules() {
  const { data, error, reload } = useResource<{ paragraphs: string[]; date: string; url: string }>(
    "/api/magic/resources?view=rules",
  );
  const [query, search] = useState("");
  const [limit, more] = useState(50);
  const [chapter, choose] = useState("");
  const book = data?.paragraphs ?? [];
  const chapters = book.filter((p) => /^\d\. [A-Z]|^(Glossary|Credits)$/.test(p));
  const start = chapter ? book.indexOf(chapter) : 0;
  const end = chapter ? book.indexOf(chapters[chapters.indexOf(chapter) + 1]) : -1;
  const results = book
    .slice(start, end < 0 ? undefined : end)
    .filter((p) => p.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="tool-page">
      <h1 className="tool-title">Magic rule book</h1>
      <p className="tool-note">
        {data?.date}{" "}
        <a className="text-brass" href={data?.url ?? rulesSite} target="_blank" rel="noreferrer">
          Wizards of the Coast ↗
        </a>
      </p>
      <div className="flex gap-2 flex-wrap">
        <input
          className="tool-input flex-1"
          type="search"
          aria-label="Search rules"
          placeholder="Rule number or keyword"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            more(50);
          }}
        />
        <select
          className="tool-input max-w-full"
          aria-label="Chapter"
          value={chapter}
          onChange={(e) => {
            choose(e.target.value);
            more(50);
          }}
        >
          <option value="">All chapters</option>
          {chapters.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      {error ? (
        <button className="tool-choice" onClick={reload}>
          Rule book unavailable · Retry
        </button>
      ) : !data ? (
        <p>Loading rules…</p>
      ) : (
        <>
          <p className="tool-note">{results.length} entries</p>
          <div className="tool-panel divide-y">
            {results.slice(0, limit).map((p, i) => (
              <p
                key={i}
                className={
                  "py-3 whitespace-pre-line " + (/^\d{1,3}\. /.test(p) ? "font-bold text-brass" : "")
                }
              >
                {p}
              </p>
            ))}
          </div>
          {limit < results.length && (
            <button className="tool-choice" onClick={() => more(limit + 50)}>
              More rules
            </button>
          )}
        </>
      )}
    </div>
  );
}
