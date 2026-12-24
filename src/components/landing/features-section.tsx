"use client";
import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ScanLine,
  LibraryBig,
  LineChart,
  ScanSearch,
  BookOpenText,
  Newspaper,
  Layers3,
  ChartColumn,
  Dices,
  Store,
  Coins,
  ArrowLeftRight,
} from "lucide-react";
import { AuraMark } from "./aura-mark";

const sections = [
  {
    title: "Collect",
    tools: [
      [ScanLine, "Identify a card", "Use your camera or a photo, then confirm the printing.", "/scanner"],
      [
        LibraryBig,
        "Organize your binders",
        "Group cards by set, game, or the ones you’ll never trade.",
        "/collection",
      ],
      [
        LineChart,
        "Follow your collection",
        "Track estimated value over time using saved snapshots.",
        "/insights",
      ],
    ],
  },
  {
    title: "Discover",
    tools: [
      [
        ScanSearch,
        "Find a printing",
        "Search Magic in seven languages, filter by set or color, and download the offline catalog.",
        "/search",
      ],
      [BookOpenText, "Look up a rule", "Find a Magic ruling by keyword, chapter, or number.", "/rules"],
      [Newspaper, "Catch up on Magic", "Read stories from MTGGoldfish and EDHREC.", "/news"],
    ],
  },
  {
    title: "Play",
    tools: [
      [Layers3, "Build a deck", "Choose a format, pick printings, and tune your list.", "/decks"],
      [ChartColumn, "Study your mana curve", "Check your spell costs, colors, and card types.", "/decks"],
      [Dices, "Play a practice hand", "Shuffle up and try the first few turns of a game.", "/decks"],
    ],
  },
  {
    title: "Trade",
    tools: [
      [
        Store,
        "Compare market prices",
        "See available quotes from TCGplayer, Cardmarket, Card Kingdom, and Cardhoarder.",
        "/search",
      ],
      [Coins, "Convert prices", "View quotes in your currency using dated ECB rates.", "/search"],
      [
        ArrowLeftRight,
        "Balance a trade",
        "Compare what you give and receive, down to the finish.",
        "/trades",
      ],
    ],
  },
] as const;

export function FeaturesSection() {
  const [index, setIndex] = useState(0);
  return (
    <section id="features" className="folio">
      <div className="site-wrap">
        <div className="folio-head">
          <h2>
            The collector’s <em>toolkit</em>
          </h2>
          <div className="folio-tabs" role="group" aria-label="Tool categories">
            {sections.map(({ title }, i) => (
              <button
                key={title}
                aria-pressed={index === i}
                aria-controls="tools"
                onClick={() => setIndex(i)}
              >
                {title}
              </button>
            ))}
          </div>
        </div>
        <div className="folio-content" id="tools">
          <div className="folio-illustration" aria-hidden="true">
            <div className="folio-card">
              <div>
                <AuraMark />
                <span>Aura</span>
              </div>
            </div>
          </div>
          <div className="folio-tools" aria-live="polite">
            {sections[index].tools.map(([Icon, title, info, url]) => (
              <Link key={title} href={url}>
                <Icon size={25} strokeWidth={1.5} />
                <div>
                  <h3>{title}</h3>
                  <p>{info}</p>
                </div>
                <ArrowUpRight size={21} />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
