const tools = [
  "/home",
  "/news",
  "/search",
  "/collection",
  "/scanner",
  "/decks",
  "/rules",
  "/trades",
  "/watchlist",
  "/settings",
  "/insights",
];
export function destination(search: string) {
  const path = new URLSearchParams(search).get("from");
  return path && tools.includes(path) ? path : "/home";
}
