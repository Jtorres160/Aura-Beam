import assert from "node:assert/strict";
import test from "node:test";
import { checkedSessionToken } from "@/lib/session-revocation";

const account = async () => ({ sessionVersion: 3, role: "USER" });

test("sign-in binds a new cookie to the live account version", async () => {
  assert.deepEqual(await checkedSessionToken({ sub: "collector" }, "collector", account), {
    sub: "collector", id: "collector", role: "USER", sessionVersion: 3,
  });
});

test("a current cookie remains valid and gets the live role", async () => {
  assert.deepEqual(await checkedSessionToken({ id: "collector", sessionVersion: 3, role: "ADMIN" }, undefined, account), {
    id: "collector", sessionVersion: 3, role: "USER",
  });
});

test("revoked and pre-migration cookies are rejected", async () => {
  assert.equal(await checkedSessionToken({ id: "collector", sessionVersion: 2 }, undefined, account), null);
  assert.equal(await checkedSessionToken({ id: "collector" }, undefined, account), null);
});

test("a deleted account cannot use an existing cookie", async () => {
  assert.equal(await checkedSessionToken({ id: "collector", sessionVersion: 3 }, undefined, async () => null), null);
});

test("a failed database check fails closed, including at sign-in", async () => {
  const unavailable = async (): Promise<never> => { throw new Error("database unavailable"); };
  assert.equal(await checkedSessionToken({ id: "collector", sessionVersion: 3 }, undefined, unavailable), null);
  assert.equal(await checkedSessionToken({}, "collector", unavailable), null);
});
