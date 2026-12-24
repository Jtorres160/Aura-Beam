import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";
// Run only with local fixtures and a disposable database. Makes real public card queries.
const origin = new URL(process.env.COLLECTOR_ORIGIN ?? "http://127.0.0.1:3000").origin;
assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/);
assert.equal(
  (await (await fetch(origin + "/api/auth/session", { redirect: "error" })).json()).user?.id,
  "dev-user",
);
assert.equal((await fetch(origin + "/api/dev/fixture-image/MTG", { redirect: "error" })).status, 200);
const { chromium } = createRequire(resolve("tmp/tools/package.json"))("playwright-core");
const browser = await chromium.launch({
  channel: "msedge",
  headless: true,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.setDefaultTimeout(35000);
const errors = [];

await page.addInitScript(() => localStorage.setItem("aura_cookie_consent", "declined"));
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (dialog) => dialog.accept());
const visit = async (path) => {
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith("/api/auth/session")),
    page.goto(origin + path, { waitUntil: "domcontentloaded" }),
  ]);
};
const button = (name) => page.getByRole("button", { name, exact: true }).first();
const click = (name) => button(name).click();
const label = (name) => page.getByLabel(name, { exact: true });
const see = async (text) => page.getByText(text, { exact: true }).first().waitFor();
const query = async (q, action) => {
  await label("Magic card name").fill(q);
  await page.getByRole("button").filter({ hasText: action }).filter({ hasText: q }).first().click();
};
const sample = Date.now();
const deck = "Test deck " + sample;
const binder = "Test binder " + sample;
const checkWidth = async () =>
  assert.equal(
    await page.locator("main").evaluate((m) => m.scrollWidth <= m.clientWidth + 1),
    true,
    page.url(),
  );
try {
  if (!process.argv[2] || process.argv.includes("tour")) {
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await visit("/");
      await page.getByRole("heading", { name: /living archive/ }).waitFor();
      await page.locator(".moonvale img").evaluate((img) => img.decode());
      await checkWidth();
      if (width < 720) {
        await click("Open navigation");
        await page.locator("#site-links a").first().click();
        await button("Open navigation").waitFor();
      }
      for (const [section, href] of Object.entries({
        Play: "/decks",
        Trade: "/trades",
        Discover: "/search",
        Collect: "/scanner",
      })) {
        await click(section);
        await page.locator(`#tools a[href="${href}"]`).first().waitFor();
        await checkWidth();
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await visit("/home");
    await click("Open menu");
    await page.getByRole("link", { name: "Collection", exact: true }).last().click();
    await page.waitForURL("**/collection");
    await checkWidth();
    console.log("Aura artwork, responsive toolkit, and mobile menu OK");
  }
  if (!process.argv[2] || process.argv.includes("navigation")) {
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 850 });
      await visit("/home");
      await see("Recently added");
      async function navigate(href) {
        if (width < 768) await click("Open menu");
        const link = page
          .locator(width < 768 ? '[role="dialog"] nav' : "aside nav")
          .locator('a[href="' + href + '"]');
        const start = Date.now();
        await link.click();
        await page.waitForURL(origin + href, { timeout: 6000 });
        await page.locator("main h1").first().waitFor();
        const ms = Date.now() - start;
        await page.waitForTimeout(400);
        assert.equal(new URL(page.url()).pathname, href);
        console.log(width, href, "single click", ms, "ms");
      }
      await navigate("/search");
      await label("Magic card name").fill("Lightning Bolt");
      await navigate("/collection");
      await page.getByRole("tab", { name: "All cards" }).click();
      const filter = page.getByPlaceholder("Search your collection...");
      await filter.pressSequentially("Charizard", { delay: 10 });
      assert.equal(await filter.inputValue(), "Charizard");
      await navigate("/search");
      await click("All games");
      await label("Card name").fill("Pikachu");
      await navigate("/home");
      await navigate("/decks");
      await navigate("/home");
      await checkWidth();
    }
  }
  if (!process.argv[2] || process.argv.includes("cards")) {
    await visit("/home");
    await label("Card name").fill("Counterspell");
    await click("Find cards");
    await page.waitForURL((u) => u.pathname === "/search" && u.searchParams.get("q") === "Counterspell");
    const counterspell = page
      .locator('main a[href^="/cards/"]')
      .filter({ has: page.getByText("Counterspell", { exact: true }) })
      .first();
    await counterspell.waitFor();
    await page.route("**/api/cards/*", (route) =>
      route.fulfill({ status: 503, json: { message: "Test outage" } }),
    );
    await counterspell.click();
    await see("Card details unavailable");
    await see("Test outage");
    await page.unroute("**/api/cards/*");
    await click("Retry");
    await page.getByRole("heading", { name: "Counterspell", exact: true }).waitFor();
    await click("Back");
    await page.waitForURL((u) => u.pathname === "/search");
    await counterspell.waitFor();
    await button("Add Counterspell to watchlist").first().click();
    await button("Counterspell is on your watchlist").waitFor();
    assert.equal(new URL(page.url()).pathname, "/search");
    console.log("All games, simulated outage, live retry and watchlist row action OK");
    for (const [game, name, view] of [
      ["POKEMON", "Pikachu", "List view"],
      ["YUGIOH", "Dark Magician", "Grid view"],
      ["MTG", "Sol Ring", "List view"],
      ["POKEMON", "Charizard", "Grid view"],
      ["YUGIOH", "Blue-Eyes White Dragon", "List view"],
      ["MTG", "Black Lotus", "Grid view"],
    ]) {
      await visit("/home");
      await see("Recently added");
      assert.equal(await label("News source").count(), 0);
      await checkWidth();
      await label("Game").selectOption(game);
      await label("Card name").fill(name);
      await click("Find cards");
      await click(view);
      const result = page
        .locator('main a[href^="/cards/"]')
        .filter({ has: page.getByText(name, { exact: true }) })
        .first();
      await result.waitFor();
      const href = await result.getAttribute("href");
      const number = (await result.innerText()).match(/#([^ ·\n]+)/)?.[1];
      assert.ok(href.endsWith("?game=" + game));
      await checkWidth();
      const start = Date.now();
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url() === origin + "/api" + href),
        result.click(),
      ]);
      assert.equal(response.status(), 200, href);
      const { data } = await response.json();
      assert.equal(data.name, name);
      assert.equal(data.game, game);
      if (number) assert.equal(data.collectorNumber, number);
      await page.getByRole("heading", { name, exact: true }).waitFor();
      await page.getByText(data.setName, { exact: true }).first().waitFor();
      console.log(name, data.setName, data.collectorNumber, Date.now() - start, "ms");
      await checkWidth();
      if (["Dark Magician", "Sol Ring", "Pikachu"].includes(name)) {
        if (!(await button("In Watchlist").count())) await click("Add to Watchlist");
        await button("In Watchlist").waitFor();
        if (!(await button("In Collection").count())) await click("Add to Collection");
        await button("In Collection").waitFor();
      }
      await click("Back");
      await page.waitForURL((u) => u.pathname === "/search" && u.searchParams.get("game") === game);
      assert.equal(await label("Card name").inputValue(), name);
      await result.waitFor();
      await checkWidth();
      await label("Card name").fill("");
      await page.locator('main a[href^="/cards/"]').first().waitFor({ state: "detached" });
    }
    await visit("/home");
    const recent = page.locator("main section").first().locator('a[href^="/cards/"]').first();
    await recent.click();
    await button("In Collection").waitFor();
    await click("Back");
    await page.getByRole("link", { name: "View all watchlist" }).click();
    await page.getByRole("link", { name: "Sol Ring", exact: true }).first().click();
    await page.getByRole("heading", { name: "Sol Ring", exact: true }).waitFor();
    await button("In Watchlist").waitFor();
    await button("In Collection").waitFor();
    await checkWidth();
    await visit("/search");
    await click("Filters");
    await label("type").selectOption("Instant");
    await query("Lightning Bolt", "View prices");
    await page.getByRole("link", { name: "Card details" }).click();
    await page.getByRole("heading", { name: "Lightning Bolt", exact: true }).waitFor();
    await click("Back");
    await see("View prices");
    assert.equal(await label("Magic card name").inputValue(), "Lightning Bolt");
    assert.equal(await label("type").inputValue(), "Instant");
    console.log("Home, list/grid, card details, saves and search restoration OK");
  }
  if (!process.argv[2] || process.argv.includes("search")) {
    await visit("/search");
    await click("Filters");
    await label("type").selectOption("Instant");
    await label("Language").selectOption("es");
    await query("Relámpago", "View prices");
    await see("Card Kingdom");
    await click("Close prices");
    await click("Reset");
    await query("Lightning Bolt", "View prices");
    await label("Display currency").selectOption("JPY");
    await page.getByText(/≈ ¥/).first().waitFor();

    await click("Add to collection");
    await see("Added");
    await click("Close prices");
    await page.context().setOffline(true);
    await click("Offline");
    await label("Magic card name").fill("lightning");
    await page.getByText(/saved prices/i).waitFor();
    await see("View prices");
    await page.context().setOffline(false);
    await checkWidth();
    console.log("Search, filters, ES/EN, quotes, conversion, save, offline filtering OK");
  }
  if (!process.argv[2] || process.argv.includes("decks")) {
    await visit("/decks");
    await click("New deck");
    await label("Deck name").fill(deck);
    await click("+ Add cards");
    await query("Lightning Bolt", "Add copy");
    await click("Done adding");
    for (let i = 0; i < 7; i++) await click("Add Lightning Bolt");
    await click("Save deck");
    await see("Saved");
    await page.reload();
    await page.getByText(deck, { exact: true }).click();
    await click("Charts");
    await page.getByText(/Average 1.00/).waitFor();
    await checkWidth();
    await click("Test");
    await see("Hand · 7");
    await click("Draw");
    await see("Hand · 8");
    assert.ok(await button("Draw").isDisabled());
    await label("Move Lightning Bolt").first().selectOption("Battlefield");
    await see("Battlefield · 1");
    await click("Lightning Bolt · Tap");
    await see("Lightning Bolt · Untap");
    await click("Next turn");
    await see("Lightning Bolt · Tap");
    await checkWidth();
    await click("Cards");
    await click("Delete deck");
    await see("New deck");
    console.log("Deck CRUD, charts, playtest, tap, empty library OK");
  }
  if (!process.argv[2] || process.argv.includes("binders")) {
    await visit("/collection");
    await click("New binder");
    await label("Binder name").fill(binder);
    await page.getByRole("checkbox").first().check();
    await click("Save binder");
    await see("Edit binder");
    await page.reload();
    await page.getByText(binder, { exact: true }).click();
    await checkWidth();
    await click("Edit binder");
    await click("Delete binder");
    await button("New binder").waitFor();
    await page.getByRole("tab", { name: "All cards" }).click();
    await label("Game").selectOption("MTG");
    await checkWidth();
    console.log("Binders, collection filtering OK");
  }
  if (!process.argv[2] || process.argv.includes("trades")) {
    await visit("/trades");
    await query("Lightning Bolt", "Give");
    await label("Manual unit price").fill("2.50");
    await see("$2.50 more given");
    await page.getByRole("button", { name: /You receive/ }).click();
    await page
      .getByRole("button")
      .filter({ hasText: "Receive" })
      .filter({ hasText: "Lightning Bolt" })
      .first()
      .click();
    await label("Manual unit price").fill("2.50");
    await see("Even trade");
    await checkWidth();
    console.log("Trade balance OK");
  }
  if (!process.argv[2] || process.argv.includes("news")) {
    await visit("/rules");
    await label("Search rules").fill("702.9a");
    await page
      .getByText(/^702\.9a/)
      .first()
      .waitFor();
    await checkWidth();
    await visit("/news");
    await label("News source").selectOption("EDHREC");
    await page.locator('a[href^="https://edhrec.com/"]').first().waitFor();
    await checkWidth();
    assert.doesNotMatch(await page.locator("main").innerText(), /&#(?:x[\da-f]+|\d+);/i);
    console.log("News, rules OK");
  }
  if (!process.argv[2] || process.argv.includes("camera")) {
    await page.setViewportSize({ width: 375, height: 667 });
    await visit("/scanner");
    await click("Open Camera");
    await page.waitForFunction(() => document.querySelector("video")?.videoWidth > 0);
    assert.equal(await page.locator("nav[aria-label=Primary]").count(), 0);
    await click("Close camera");
    await button("Open Camera").waitFor();
    assert.equal(await page.locator("nav[aria-label=Primary]").count(), 1);
    console.log("Virtual camera, close and navigation OK");
  }
  if (process.argv.includes("download")) {
    await visit("/search");
    await click("Offline");
    await page.getByText(/Download catalog/).click();
    await page.getByText(/Catalog saved/).waitFor({ timeout: 90000 });
    await page.context().setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("searchbox").fill("Llanowar Elves");
    await page
      .getByText(/Llanowar Elves/)
      .first()
      .waitFor();
    console.log("Downloaded catalog survives offline reload");
  }
  assert.deepEqual(errors, []);
} catch (e) {
  console.log(
    await page
      .locator("body")
      .innerText()
      .then((t) => t.slice(0, 780)),
    errors,
  );
  throw e;
} finally {
  await browser.close();
}
