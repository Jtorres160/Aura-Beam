export const feeds = {
  MTGGoldfish: "https://www.mtggoldfish.com/feed",
  EDHREC: "https://edhrec.com/articles/feed",
};
export type Article = { title: string; url: string; date: string; source: string };
export function articles(xml: string, source: keyof typeof feeds): Article[] {
  const items: Article[] = [];
  for (const [item] of xml.matchAll(/<(?:entry|item)\b[^>]*>[\s\S]*?<\/(?:entry|item)>/gi)) {
    const title = item
      .match(/<title[^>]*>([\s\S]+?)<\/title>/i)?.[1]
      .replace(/<!\[CDATA\[|\]\]>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(x[\da-f]+|\d+);/gi, (entity, code: string) => {
        const n = /^x/i.test(code) ? parseInt(code.slice(1), 16) : Number(code);
        return n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : entity;
      })
      .trim();
    const link = item.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? item.match(/<link>([^<]+)<\/link>/i)?.[1];
    const date = Date.parse(item.match(/<(?:published|pubDate)>([^<]+)/i)?.[1] ?? "");
    if (!title || !link || !Number.isFinite(date) || !URL.canParse(link)) continue;
    const url = new URL(link);
    if (url.origin !== new URL(feeds[source]).origin) continue;
    items.push({ title, date: new Date(date).toISOString(), source, url: url.href });
  }
  return items.slice(0, 10);
}
export const rulesSite = "https://magic.wizards.com/en/rules";
export function rulesLink(html: string) {
  const href = html.match(/href="(https:\/\/media\.wizards\.com\/[^"]*?MagicCompRules[^"]*?\.txt)"/i)?.[1];
  if (!href) throw new Error("No rules file");
  return new URL(href).href;
}
export function parseBook(text: string) {
  const lines = text
    .replaceAll("\r", "")
    .split(/\n\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const start = lines.findIndex((l) => /^100\.1\.\s/.test(l));
  if (start < 0) throw new Error("Unrecognized rule book");
  return {
    date: lines.find((l) => l.includes("effective as of")),
    paragraphs: lines.slice(Math.max(0, start - 2)),
  };
}
