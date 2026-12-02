import assert from "node:assert/strict";
import test from "node:test";
import { fixtureById, fixtureForImage, fixtureImage, localFixturesEnabled } from "@/lib/scanner/local-fixtures";

test("local fixture recognition requires explicit development mode and exact image bytes", async () => {
  const before = {
    node: process.env.NODE_ENV,
    flag: process.env.NEXT_PUBLIC_AURA_LOCAL_FIXTURES,
    db: process.env.DATABASE_URL,
  };
  try {
    Object.assign(process.env, {
      NODE_ENV: "development",
      NEXT_PUBLIC_AURA_LOCAL_FIXTURES: "1",
      DATABASE_URL: "postgresql://postgres:fixture@127.0.0.1:38424/postgres",
    });
    assert.equal(localFixturesEnabled(), true);
    for (const game of ["MTG", "POKEMON", "YUGIOH"] as const) {
      const image = `data:image/png;base64,${(await fixtureImage(game)).toString("base64")}`;
      const card = await fixtureForImage(image);
      assert.equal(card?.game, game);
      assert.match(card!.name, /LOCAL FIXTURE/);
      assert.equal(card?.price.marketPrice, null);
      assert.equal(fixtureById(card!.externalId, game)?.externalId, card?.externalId);
      assert.equal(fixtureById(card!.externalId, "MTG" === game ? "POKEMON" : "MTG"), null);
      assert.equal(await fixtureForImage(`${image.slice(0, -4)}AAAA`), null);
    }
    Object.assign(process.env, { NODE_ENV: "production" });
    assert.equal(localFixturesEnabled(), false);
    assert.equal(fixtureById("local-fixture-mtg", "MTG"), null);
    Object.assign(process.env, { NODE_ENV: "development" });
    process.env.DATABASE_URL = "postgresql://postgres:fixture@example.com/postgres";
    assert.equal(localFixturesEnabled(), false);
  } finally {
    for (const [key, value] of Object.entries({ NODE_ENV: before.node, NEXT_PUBLIC_AURA_LOCAL_FIXTURES: before.flag, DATABASE_URL: before.db })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
