// Apply before the automatic skip/retry path. Never leave an unsaved
// batch behind when a provider goes offline.
export function scanOutage(status: number, stage: string, message: string, queued: number) {
  if (status !== 503) return null;
  return {
    screen: queued > 0 ? "bulk-review" : "error",
    message: stage === "ocr" ? "Card recognition is temporarily unavailable." : message,
  } as const;
}
