import { collectorNumberKey, nameMatchesOcr, printedTotalFromCollectorNumber } from "@/lib/scanner/evidence";
import type { CandidatePrinting, FieldReading } from "@/lib/scanner/evidence";
import type { Decision } from "@/lib/scanner/decision";

export function hasPrintingConflict(
  game: string,
  full: { setCode: string; collectorNumber: string },
  strip: { setCode?: FieldReading; collectorNumber?: FieldReading },
): boolean {
  if (game !== "MTG" && game !== "POKEMON") return false;
  const fullNumber = full.collectorNumber;
  const stripNumber = strip.collectorNumber?.value ?? "";
  if (collectorNumberKey(fullNumber) && collectorNumberKey(stripNumber)) {
    if (collectorNumberKey(fullNumber) !== collectorNumberKey(stripNumber)) return true;
    const fullTotal = printedTotalFromCollectorNumber(fullNumber);
    const stripTotal = printedTotalFromCollectorNumber(stripNumber);
    if (fullTotal !== null && stripTotal !== null && fullTotal !== stripTotal) return true;
  }
  // Pokémon provider codes and printed symbols can use different vocabularies.
  const fullSet = full.setCode.trim().toLowerCase();
  const stripSet = strip.setCode?.value.trim().toLowerCase();
  return game === "MTG" && !!fullSet && !!stripSet && fullSet !== stripSet;
}

export function verifyScanDecision(
  decision: Decision,
  evidence: { name: string; collectorNumber: string; conflict: boolean },
  printings: readonly CandidatePrinting[],
): Decision {
  if (decision.action !== "accept" || !decision.printing) return decision;
  const { printing } = decision;
  const number = collectorNumberKey(evidence.collectorNumber);
  const actual = collectorNumberKey(printing.collectorNumber ?? "");
  if (
    !evidence.conflict &&
    nameMatchesOcr(evidence.name, printing.name) &&
    (printing.game === "YUGIOH" || !number || !actual || number === actual)
  ) {
    return decision;
  }
  const candidates = decision.candidates ?? (printings.length ? [...printings] : [printing]);
  return {
    ...decision,
    action: "disambiguate",
    candidates,
    bestMatchExternalId: undefined,
  };
}

/** Order a review list using printed evidence. This never promotes a choice
 * to an acceptance. Disagreeing reads keep the existing visual/provider order. */
export function rankReviewCandidates(
  decision: Decision,
  evidence: { setCode: string; collectorNumber: string; conflict: boolean },
): Decision {
  const candidates = decision.candidates;
  if (decision.action !== "disambiguate" || !candidates || candidates.length < 2 || evidence.conflict) return decision;
  const number = collectorNumberKey(evidence.collectorNumber);
  const total = printedTotalFromCollectorNumber(evidence.collectorNumber);
  const set = evidence.setCode.trim().toLowerCase();
  const weight = (card: CandidatePrinting) => {
    if (card.game === "YUGIOH") return 0;
    const printedNumber = collectorNumberKey(card.collectorNumber ?? "");
    const numberMatches = !!number && number === printedNumber;
    const totalMatches = numberMatches && total !== null && total === card.setPrintedSize;
    const setMatches = !!set && set === card.setCode?.toLowerCase();
    return (numberMatches ? 3 : 0) + (totalMatches ? 3 : 0) + (setMatches ? 2 : 0);
  };
  const ranked = candidates.map((card) => ({ card, weight: weight(card) }))
    .sort((a, b) => b.weight - a.weight)
    .map(({ card }) => card);
  if (ranked.every((card, i) => card === candidates[i])) return decision;
  return { ...decision, candidates: ranked, bestMatchExternalId: undefined };
}
