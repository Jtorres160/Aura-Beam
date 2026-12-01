import assert from "node:assert/strict";
import test from "node:test";
import { PendingScannerWriteStore } from "@/lib/collections/pending-scanner-write";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

const key = "550e8400-e29b-41d4-a716-446655440000";
const single = { kind: "single" as const, payload: { cardId: "card-a", scanId: "scan-a" } };
const bulk = { kind: "bulk" as const, payload: { cardIds: ["card-a", "card-b", "card-a"] } };
const networkError = (async () => { throw new Error("connection lost"); }) as typeof fetch;

test("reload retries the exact saved single payload and key", async () => {
  const storage = memoryStorage();
  const firstTab = new PendingScannerWriteStore(storage);
  assert.equal((await firstTab.save("collector", single, () => key, networkError)).outcome, "retryable");

  const reloaded = new PendingScannerWriteStore(storage);
  assert.deepEqual(reloaded.load("collector")?.payload, single.payload);
  const calls: Array<{ url: string; key: string | null; body: unknown }> = [];
  const replay = (async (url: string, init?: RequestInit) => {
    calls.push({ url, key: new Headers(init?.headers).get("Idempotency-Key"), body: JSON.parse(String(init?.body)) });
    return { ok: true, status: 201, json: async () => ({ success: true, archive: { totalCards: 2, quantity: 1 } }) } as Response;
  }) as typeof fetch;
  assert.equal((await reloaded.retry("collector", replay))?.outcome, "success");
  assert.deepEqual(calls, [{ url: "/api/collections/add", key, body: single.payload }]);
  assert.equal(new PendingScannerWriteStore(storage).load("collector"), null);
});

test("bulk receipt replay clears the pending operation", async () => {
  const storage = memoryStorage();
  const store = new PendingScannerWriteStore(storage);
  await store.save("collector", bulk, () => key, networkError);
  const replay = (async (_url: string, init?: RequestInit) => {
    assert.equal(new Headers(init?.headers).get("Idempotency-Key"), key);
    assert.deepEqual(JSON.parse(String(init?.body)), bulk.payload);
    return { ok: true, status: 201, json: async () => ({ success: true, archive: { totalCards: 3, added: 3 } }) } as Response;
  }) as typeof fetch;
  assert.equal((await new PendingScannerWriteStore(storage).retry("collector", replay))?.outcome, "success");
  assert.equal(new PendingScannerWriteStore(storage).load("collector"), null);
});

test("network and server failures retain the exact operation", async () => {
  const storage = memoryStorage();
  const store = new PendingScannerWriteStore(storage);
  await store.save("collector", single, () => key, networkError);
  const unavailable = (async () => ({ ok: false, status: 503, json: async () => ({ success: false }) } as Response)) as typeof fetch;
  assert.equal((await store.retry("collector", unavailable))?.outcome, "retryable");
  assert.equal(new PendingScannerWriteStore(storage).load("collector")?.key, key);
});

test("a changed payload is never sent under the pending key", async () => {
  const store = new PendingScannerWriteStore(memoryStorage());
  await store.save("collector", single, () => key, networkError);
  let called = false;
  const unexpected = (async () => { called = true; throw new Error("must not send"); }) as typeof fetch;
  const changed = await store.save("collector", { kind: "single", payload: { cardId: "card-b" } }, () => {
    throw new Error("must not create a key");
  }, unexpected);
  assert.equal(changed.outcome, "retryable");
  assert.equal(called, false);
  assert.equal(store.load("collector")?.key, key);
});

test("a definitive conflict clears pending, and unavailable storage remains in-memory only", async () => {
  const storage = memoryStorage();
  const store = new PendingScannerWriteStore(storage);
  await store.save("collector", single, () => key, networkError);
  const conflict = (async () => ({ ok: false, status: 409, json: async () => ({ success: false }) } as Response)) as typeof fetch;
  assert.equal((await store.retry("collector", conflict))?.outcome, "terminal");
  assert.equal(new PendingScannerWriteStore(storage).load("collector"), null);

  const noStorage = new PendingScannerWriteStore(null);
  assert.equal((await noStorage.save("collector", single, () => key, networkError)).outcome, "retryable");
  assert.equal(noStorage.storageAvailable, false);
  assert.equal(noStorage.load("collector")?.key, key);
  assert.equal(new PendingScannerWriteStore(null).load("collector"), null);
});
