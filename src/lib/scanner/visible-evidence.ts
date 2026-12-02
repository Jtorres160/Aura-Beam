/** Only display OCR observations actually returned by the scanner. */
export function visibleScanEvidence(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const fields = value as Record<string, unknown>;
  const labels: Array<[string, string]> = [
    ["name", "Name read"],
    ["setCode", "Set code read"],
    ["collectorNumber", "Collector number read"],
  ];
  return labels.flatMap(([key, label]) => {
    const observation = fields[key];
    return typeof observation === "string" && observation.trim()
      ? [`${label}: ${observation.trim().slice(0, 100)}`]
      : [];
  });
}
