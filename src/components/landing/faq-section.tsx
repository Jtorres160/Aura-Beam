import { Plus } from "lucide-react";
const questions = [
  [
    "Which games can I collect?",
    "Scan and organize Magic: The Gathering, Pokémon, and Yu-Gi-Oh! cards. Deck building, playtesting, trade comparisons, news, and the rule book focus on Magic.",
  ],
  [
    "Can I choose the exact printing?",
    "Yes. Compare the set, collector number, and art when reviewing a scan. If you can’t verify the match, search for the printing before adding it.",
  ],
  [
    "Where do prices come from?",
    "Magic search shows Scryfall quotes and available Card Kingdom listings. Coverage varies by printing and finish. Aura shows the date for exchange rates and flags missing prices.",
  ],
  [
    "What can I do offline?",
    "In Magic search, select Offline to filter recent results or download the catalog. Open /search again to browse the downloaded text without a connection. Fresh prices, card images, scans, and account changes require internet access.",
  ],
];
export function FaqSection() {
  return (
    <section id="faq" className="site-wrap field-guide">
      <div>
        <p className="site-kicker">Field notes</p>
        <h2>Questions</h2>
      </div>
      <div>
        {questions.map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <Plus size={19} />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
