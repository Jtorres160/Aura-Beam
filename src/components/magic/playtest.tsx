"use client";
import Image from "next/image";
import { useState } from "react";
import { shuffle, statistics, colors, type Line } from "@/lib/magic/cards";

function Bars({ title, values }: { title: string; values: Record<string, number> }) {
  const peak = Math.max(1, ...Object.values(values));
  return (
    <section className="tool-panel space-y-3">
      <h3 className="font-bold">{title}</h3>
      {Object.entries(values).map(([key, n]) => (
        <div key={key} className="flex gap-3 items-center text-sm">
          <div className="w-24">{key}</div>
          <div className="flex-1 rounded bg-background">
            <div style={{ width: (n / peak) * 100 + "%" }} className="rounded h-3 bg-brass" />
          </div>
          <b>{n}</b>
        </div>
      ))}
      {!Object.keys(values).length && <p className="tool-note">No spells yet</p>}
    </section>
  );
}
export function Charts({ cards }: { cards: Line[] }) {
  const { average, curve, byType, byColor } = statistics(cards);
  return (
    <div className="space-y-4">
      <section className="tool-panel">
        <h3 className="font-bold">Mana curve</h3>
        <p className="tool-note">Average {average?.toFixed(2) ?? "—"} · Lands excluded</p>
        <div className="flex gap-2 mt-5 items-end">
          {curve.map((n, i) => (
            <div className="text-center text-sm flex-1" key={i}>
              <b>{n}</b>
              <div
                className="bg-brass rounded-t mt-2"
                style={{ height: 2 + (120 * n) / Math.max(1, ...curve) }}
              />
              <div className="border-t pt-2">{i === 7 ? "7+" : i}</div>
            </div>
          ))}
        </div>
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        <Bars title="Card types" values={byType} />
        <Bars
          title="Spell colors"
          values={Object.fromEntries(
            Object.entries(byColor).map(([k, n]) => [colors[k as keyof typeof colors], n]),
          )}
        />
      </div>
    </div>
  );
}
const zones = ["Hand", "Battlefield", "Graveyard", "Exile"] as const;
type Zone = (typeof zones)[number];
function deal(cards: Line[]) {
  const list = shuffle(cards.flatMap((c) => Array.from({ length: c.qty }, () => ({ ...c, tapped: false }))));
  return {
    Hand: list.slice(0, 7),
    Library: list.slice(7),
    Battlefield: list.slice(0, 0),
    Graveyard: list.slice(0, 0),
    Exile: list.slice(0, 0),
  };
}
export function Playtest({ cards, commander }: { cards: Line[]; commander: boolean }) {
  const [board, update] = useState(() => deal(cards));
  const [life, change] = useState(commander ? 40 : 20);
  const [turn, setTurn] = useState(1);
  function move(from: Zone | "Library", i: number, to: Zone | "Library") {
    const source = board[from].slice();
    const [card] = source.splice(i, 1);
    if (card) update({ ...board, [from]: source, [to]: [...board[to], { ...card, tapped: false }] });
  }
  function draw(advance = false) {
    const [card, ...rest] = board.Library;
    if (advance) setTurn(turn + 1);
    update({
      ...board,
      Library: rest,
      Hand: card ? [...board.Hand, card] : board.Hand,
      Battlefield: advance ? board.Battlefield.map((c) => ({ ...c, tapped: false })) : board.Battlefield,
    });
  }
  return (
    <div className="space-y-4">
      <div className="flex gap-2 flex-wrap items-center">
        <button className="tool-choice" aria-label="Lose life" onClick={() => change(life - 1)}>
          −
        </button>
        <b>{life} life</b>
        <button aria-label="Gain life" className="tool-choice" onClick={() => change(life + 1)}>
          +
        </button>
        <span className="ml-auto">
          Turn {turn} · Library {board.Library.length}
        </span>
      </div>
      <div className="flex gap-2 flex-wrap">
        <button className="tool-action" onClick={() => draw()} disabled={!board.Library.length}>
          Draw
        </button>
        <button className="tool-choice" onClick={() => draw(true)}>
          Next turn
        </button>
        <button className="tool-choice" onClick={() => update({ ...board, Library: shuffle(board.Library) })}>
          Shuffle
        </button>
        <button
          className="tool-choice"
          onClick={() => {
            setTurn(1);
            change(commander ? 40 : 20);
            update(deal(cards));
          }}
        >
          New hand
        </button>
      </div>
      <p className="tool-note">
        Solo practice · Next turn untaps and draws. Move cards and resolve effects manually.
      </p>
      {zones.map((z) => (
        <section key={z} className="space-y-2">
          <h3 className="font-semibold">
            {z} · {board[z].length}
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
            {board[z].map((c, i) => (
              <div className="rounded-xl overflow-hidden bg-card p-2 space-y-2" key={i}>
                <button
                  className="w-full text-sm"
                  disabled={z !== "Battlefield"}
                  onClick={() =>
                    update({
                      ...board,
                      Battlefield: board.Battlefield.map((v, j) =>
                        i === j ? { ...v, tapped: !v.tapped } : v,
                      ),
                    })
                  }
                >
                  {c.image && (
                    <Image
                      unoptimized
                      width={488}
                      height={680}
                      alt=""
                      className={
                        "rounded-md w-full h-auto mb-2 " +
                        (c.tapped ? "rotate-90 scale-[0.69] opacity-65" : "")
                      }
                      src={c.image}
                    />
                  )}
                  {c.name}
                  {z === "Battlefield" && (c.tapped ? " · Untap" : " · Tap")}
                </button>
                <select
                  className="tool-input w-full !text-sm"
                  aria-label={"Move " + c.name}
                  value=""
                  onChange={(e) => move(z, i, e.target.value as Zone | "Library")}
                >
                  <option value="" disabled>
                    Move to…
                  </option>
                  {zones
                    .filter((target) => target !== z)
                    .map((target) => (
                      <option key={target}>{target}</option>
                    ))}
                  <option value="Library">Bottom of library</option>
                </select>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
