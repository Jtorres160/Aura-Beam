import type { CardSearchResult, SearchOutcome } from "./types";

/** A preview contains only confirmed matches. Never interpret a dropped stream as a completed search. */
export async function readSearch(
  response: Response,
  preview: (cards: CardSearchResult[]) => void,
): Promise<SearchOutcome> {
  if (!response.ok || !response.body) throw new Error("Search unavailable");
  if (!response.headers.get("content-type")?.includes("application/x-ndjson")) {
    const data = await response.json();
    if (!data.success) throw new Error("Search unavailable");
    return data;
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("Search interrupted");
      const lines = (buffer + value).split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        const message = JSON.parse(line);
        if (message.partial) preview(message.cards);
        else if (message.success) return message;
        else throw new Error("Search unavailable");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
