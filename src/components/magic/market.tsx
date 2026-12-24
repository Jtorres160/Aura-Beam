"use client";
import Image from "next/image";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { converted, money, type Printing } from "@/lib/magic/cards";
import { addCardToCollection } from "@/lib/collections/add-to-collection";
import { Currency, useResource, type Rates } from "./shared";
import { useSearchParams } from "next/navigation";
import { Picker } from "./picker";

function Market({ card, close }: { card: Printing; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const kingdom = useResource<{ date: string; normal?: number; foil?: number }>(
    "/api/magic/kingdom?id=" + card.id,
  );
  const { data: rates } = useResource<Rates>("/api/magic/resources?view=rates");
  const [currency, setCurrency] = useState("USD");
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState("");
  const [saved, mark] = useState(false);
  async function add() {
    setAdding(true);
    const res = await addCardToCollection({ cardId: card.id, game: "MTG" });
    setResult(res.message);
    mark(res.ok);
    setAdding(false);
  }
  const price = (n: number | null | undefined, unit = "USD") => {
    if (n == null) return "—";
    const amount = converted(n, unit, currency, rates?.perEuro);
    return (
      <>
        {money(n, unit)}
        {unit !== currency && amount !== null && (
          <small className="block text-muted-foreground">≈ {money(amount, currency)}</small>
        )}
      </>
    );
  };
  return (
    <dialog
      ref={dialog}
      onClose={close}
      className="m-auto w-[95vw] max-w-3xl max-h-[88svh] rounded-2xl bg-background text-foreground backdrop:bg-black/70"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 px-4 py-2 bg-background">
        <h2 className="text-lg font-bold">
          {card.printed} · {card.set.toUpperCase()} #{card.number}
        </h2>
        <button className="tool-choice" aria-label="Close prices" onClick={() => dialog.current?.close()}>
          <X size={18} />
        </button>
      </div>
      <div className="grid sm:grid-cols-[35%_1fr] items-start p-4 gap-5">
        {card.image && (
          <Image
            unoptimized
            width={488}
            height={680}
            onError={(e) => (e.currentTarget.hidden = true)}
            className="rounded-xl w-36 sm:w-full mx-auto"
            alt={card.name}
            src={card.image}
          />
        )}
        <div className="space-y-4">
          <div>
            <b>
              {card.type} {card.cost}
            </b>
            <p className="tool-note mt-2 whitespace-pre-line">{card.text}</p>
          </div>
          <Currency value={currency} onChange={setCurrency} rates={rates} />
          <table className="w-full text-right text-sm tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th className="text-left">Market</th>
                <th>Regular</th>
                <th>Foil</th>
              </tr>
            </thead>
            <tbody className="[&_td]:py-2 [&_tr]:border-t">
              <tr>
                <td className="text-left">TCGplayer</td>
                <td>{price(card.usd)}</td>
                <td>{price(card.foil)}</td>
              </tr>
              <tr>
                <td className="text-left">Cardmarket</td>
                <td>{price(card.eur, "EUR")}</td>
                <td>{price(card.eurFoil, "EUR")}</td>
              </tr>
              <tr>
                <td className="text-left">Card Kingdom</td>
                {kingdom.data ? (
                  <>
                    <td>{price(kingdom.data.normal)}</td>
                    <td>{price(kingdom.data.foil)}</td>
                  </>
                ) : (
                  <td colSpan={2}>
                    {kingdom.error ? <button onClick={kingdom.reload}>Retry</button> : "Loading…"}
                  </td>
                )}
              </tr>
              <tr>
                <td className="text-left">Cardhoarder</td>
                <td colSpan={2}>{card.tix === null ? "—" : card.tix + " TIX · MTGO"}</td>
              </tr>
            </tbody>
          </table>
          <p className="tool-note text-xs">
            Scryfall estimates · Card Kingdom in-stock retail {kingdom.data?.date.slice(0, 10)}. A dash means
            no quote. Saved results may be outdated.
          </p>
          <div className="flex flex-wrap gap-2">
            <button className="tool-action" onClick={add} disabled={adding || saved}>
              {saved ? "Added" : adding ? "Adding…" : "Add to collection"}
            </button>
            <Link className="tool-choice" href={"/cards/" + encodeURIComponent(card.id) + "?game=MTG"}>
              Card details
            </Link>
          </div>
          {result && <p role="status">{result}</p>}
        </div>
      </div>
    </dialog>
  );
}
export function MagicSearch() {
  const params = useSearchParams();
  const [card, setCard] = useState<Printing>();
  return (
    <>
      <Picker select={setCard} searchParams={params} />
      {card && <Market card={card} close={() => setCard(undefined)} />}
    </>
  );
}
