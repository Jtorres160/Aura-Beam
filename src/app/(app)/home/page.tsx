"use client";

import Form from "next/form";
import Link from "next/link";
import { ArrowRight, Camera, Heart, Layers, Library, Search } from "lucide-react";
import { AuraMark } from "@/components/landing/aura-mark";
import { useResource } from "@/components/magic/shared";

type Preview = {
  id: string;
  name: string;
  game: string;
  setName: string;
  collectorNumber?: string | null;
  thumbnailUrl?: string | null;
  imageUrl?: string | null;
};
type Overview = {
  copies: number;
  decks: number;
  watchCount: number;
  recent: { card: Preview; quantity: number }[];
  watching: { card: Preview }[];
};

function CardLink({ card, quantity }: { card: Preview; quantity?: number }) {
  const src = quantity ? card.imageUrl || card.thumbnailUrl : card.thumbnailUrl || card.imageUrl;
  return (
    <Link
      href={`/cards/${encodeURIComponent(card.id)}?game=${card.game}`}
      className={quantity ? "group block min-w-0" : "group flex items-center gap-3 py-3 first:pt-0"}
    >
      <div
        className={`card-frame relative grid place-items-center bg-secondary overflow-hidden ${quantity ? "mb-2" : "w-12 shrink-0"}`}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="size-full object-cover" alt="" src={src} />
        ) : (
          <AuraMark className="w-1/2 text-brass" />
        )}
        {quantity && quantity > 1 && (
          <span className="absolute bottom-1 right-1 rounded-md bg-black/85 px-2 py-1 text-xs font-semibold text-white">
            ×{quantity}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="line-clamp-2 text-sm font-semibold group-hover:text-brass">{card.name}</p>
        <p className="line-clamp-2 text-xs text-muted-foreground mt-1">
          {card.setName}
          {card.collectorNumber && " · #" + card.collectorNumber}
        </p>
      </div>
    </Link>
  );
}

function Heading({ title, href }: { title: string; href: string }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-4">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <Link
        href={href}
        aria-label={"View all " + title.toLowerCase()}
        className="flex items-center gap-1 text-sm text-brass hover:underline"
      >
        View all <ArrowRight size={15} />
      </Link>
    </div>
  );
}

export default function Home() {
  const { data, error, reload } = useResource<Overview>("/api/home");
  return (
    <div className="tool-page">
      <header className="flex items-center justify-between">
        <h1 className="tool-title">Overview</h1>
        <Link className="tool-action hidden md:inline-flex" href="/scanner">
          <Camera size={17} />
          Scan a card
        </Link>
      </header>
      <Form
        action="/search"
        role="search"
        className="flex items-center gap-3 rounded-xl bg-card border border-border p-2 pl-4 focus-within:border-brass"
      >
        <Search className="hidden min-[375px]:block text-muted-foreground shrink-0" size={20} />
        <input type="hidden" name="mode" value="all" />
        <input
          aria-label="Card name"
          type="search"
          required
          pattern=".*\S.*"
          maxLength={100}
          name="q"
          placeholder="Search cards"
          className="min-w-0 flex-1 outline-none placeholder:text-sm"
        />
        <select aria-label="Game" name="game" className="bg-card max-w-28 text-sm outline-offset-2">
          <option value="">All games</option>
          <option value="MTG">Magic</option>
          <option value="POKEMON">Pokémon</option>
          <option value="YUGIOH">Yu-Gi-Oh!</option>
        </select>
        <button className="tool-action !px-3" aria-label="Find cards">
          <ArrowRight size={18} />
        </button>
      </Form>

      {error ? (
        <button className="tool-choice" onClick={reload}>
          Overview unavailable · Retry
        </button>
      ) : !data ? (
        <p role="status" className="tool-note">
          Loading your collection…
        </p>
      ) : (
        <>
          <div className="grid grid-cols-3 rounded-2xl border border-brass/15 bg-gradient-to-br from-brass/10 via-card to-card divide-x divide-border py-5">
            {[
              { Icon: Library, label: "Cards", value: data.copies, href: "/collection" },
              { Icon: Layers, label: "Decks", value: data.decks, href: "/decks" },
              { Icon: Heart, label: "Watching", value: data.watchCount, href: "/watchlist" },
            ].map(({ Icon, label, value, href }) => (
              <Link key={href} href={href} className="px-3 sm:px-7 group">
                <div className="flex items-center gap-1.5 text-xs sm:text-sm text-muted-foreground group-hover:text-brass">
                  <Icon size={15} className="text-brass" />
                  {label}
                </div>
                <p className="font-medium text-2xl sm:text-3xl tracking-tight mt-1 tabular-nums">
                  {value.toLocaleString()}
                </p>
              </Link>
            ))}
          </div>

          <div className="grid lg:grid-cols-[1.8fr_1fr] gap-8 pt-3">
            <section className="min-w-0">
              <Heading title="Recently added" href="/collection" />
              {data.recent.length ? (
                <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:gap-x-5">
                  {data.recent.map(({ card, quantity }) => (
                    <CardLink key={card.id} card={card} quantity={quantity} />
                  ))}
                </div>
              ) : (
                <div className="tool-panel text-center !py-10">
                  <div className="relative mx-auto h-24 w-16 mb-5" aria-hidden>
                    {[-18, 18, 0].map((angle) => (
                      <div
                        key={angle}
                        style={{ transform: `rotate(${angle}deg)` }}
                        className="absolute inset-0 origin-bottom grid place-items-center rounded-lg bg-card border border-brass/40 shadow-md"
                      >
                        <AuraMark className="size-9 text-brass" />
                      </div>
                    ))}
                  </div>
                  <h3 className="font-semibold">Start your collection</h3>
                  <p className="tool-note mt-1">Scan or search for your first card.</p>
                  <Link className="tool-choice mt-4" href="/search">
                    Browse cards
                  </Link>
                </div>
              )}
            </section>
            <section className="min-w-0">
              <Heading title="Watchlist" href="/watchlist" />
              <div className="tool-panel divide-y">
                {data.watching.length ? (
                  data.watching.map(({ card }) => <CardLink key={card.id} card={card} />)
                ) : (
                  <div className="space-y-3">
                    <Heart className="text-brass" size={22} />
                    <h3 className="font-semibold">Keep an eye on a card</h3>
                    <p className="tool-note">Select the heart on a search result to save it here.</p>
                    <Link
                      className="inline-flex items-center gap-2 text-sm text-brass hover:underline"
                      href="/search?mode=all"
                    >
                      Find a card <ArrowRight size={15} />
                    </Link>
                  </div>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
