// Requires the local fixture dev server, with a disposable database.
import assert from "node:assert/strict";
const url = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname) && url.protocol === "http:");
const request = (path, init) => fetch(url.origin + path, { ...init, redirect: "error" });
const session = await (await request("/api/auth/session")).json();
assert.equal(session.user.id, "dev-user");
const post = (body) =>
  request("/api/library", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
for (const kind of ["deck", "binder"]) {
  const item = {
    kind,
    id: "",
    name: "Demo " + crypto.randomUUID(),
    format: "Standard",
    cards: [],
    entryIds: [],
  };
  const saved = await (await post(item)).json();
  assert.ok(saved.id);
  const change = { ...saved, kind, name: "Updated " + item.name };
  const update = await post(change);
  assert.equal(update.status, 200);
  const modified = await update.json();
  assert.equal(modified.name, change.name);
  assert.equal((await post(change)).status, 409);
  const lists = await (await request("/api/library")).json();
  assert.ok(lists[kind + "s"].some((list) => list.name === change.name));
  assert.equal((await post({ ...modified, kind, remove: true })).status, 200);
  assert.equal((await post({ ...modified, kind, remove: true })).status, 409);
  console.log(kind + " create, update, stale write, read and removal passed");
}
assert.equal(
  (await post({ kind: "binder", name: "Private", id: "", entryIds: ["unknown-entry"] })).status,
  400,
);
assert.equal(
  (await post({ kind: "deck", name: "Invalid", id: "", format: "Modern", cards: [{ qty: -1 }] })).status,
  400,
);
console.log("Invalid deck and inaccessible collection entry rejected.");
