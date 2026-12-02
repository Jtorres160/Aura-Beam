import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { previewPath, readJson, rowPath, writeJson } from "./store.mjs";
import { cleanLabel, suggestedGroups } from "./truth.mjs";

export async function stateFor(run, truthPath) {
  const inventory = await readJson(join(run, "inventory.json"), null);
  if (!inventory) throw new Error("Run the scan command to create an inventory first.");
  const truth = await readJson(truthPath, { version: 1, labels: {} });
  const entries = await Promise.all(inventory.photos.map(async (entry) => ({
    ...entry, scan: await readJson(rowPath(run, entry.id), null), label: truth.labels[entry.id] ?? null,
  })));
  const hints = suggestedGroups(entries);
  for (const entry of entries) entry.groupHint = hints.get(entry.id) ?? null;
  return { entries, unsupported: inventory.unsupported };
}

async function payload(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16_384) throw new Error("Review entry is too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function startReview(run, port, truthPath) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Choose a local port between 1024 and 65535.");
  await stateFor(run, truthPath);
  const token = randomBytes(32).toString("hex");
  const origin = `http://127.0.0.1:${port}`;
  const assets = new Map([
    ["/", ["review.html", "text/html; charset=utf-8"]],
    ["/review.css", ["review.css", "text/css; charset=utf-8"]],
    ["/review-client.mjs", ["review-client.mjs", "text/javascript; charset=utf-8"]],
  ]);
  let writes = Promise.resolve();
  const server = createServer(async (req, res) => {
    const json = (status, data) => res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(data));
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy",
      "default-src 'self'; img-src 'self' https:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    try {
      if (req.headers.host !== `127.0.0.1:${port}`) return json(400, { error: "Use the loopback address shown in the terminal." });
      const path = new URL(req.url, origin).pathname;
      if (req.method === "GET" && assets.has(path)) {
        const [name, contentType] = assets.get(path);
        const contents = await readFile(new URL(name, import.meta.url), "utf8");
        return res.writeHead(200, { "Content-Type": contentType }).end(contents.replace("__REVIEW_TOKEN__", token));
      }
      if (req.method === "GET" && path === "/api/state") return json(200, await stateFor(run, truthPath));
      const photo = /^\/(preview|original)\/([a-f0-9]{64})$/.exec(path);
      if (req.method === "GET" && photo) {
        const [, kind, id] = photo;
        const inventory = await readJson(join(run, "inventory.json"), null);
        const member = inventory?.photos.find((entry) => entry.id === id);
        if (!member) return json(404, { error: "Unknown photograph." });
        if (kind === "preview") {
          const bytes = await readFile(previewPath(run, id)).catch(() => null);
          if (!bytes) return json(404, { error: "Preview unavailable." });
          return res.writeHead(200, { "Content-Type": "image/jpeg" }).end(bytes);
        }
        const root = await realpath(inventory.source);
        const target = await realpath(resolve(root, member.files[0]));
        const within = relative(root, target);
        if (!within || within === ".." || within.startsWith(".." + sep) || isAbsolute(within) || !(await stat(target)).isFile()) {
          return json(404, { error: "Original unavailable." });
        }
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(member.files[0].split(/[\\/]/).at(-1))}`,
        });
        const stream = createReadStream(target);
        stream.once("error", () => res.destroy());
        stream.pipe(res);
        return;
      }
      const review = /^\/api\/labels\/([a-f0-9]{64})$/.exec(path);
      if (req.method === "PUT" && review) {
        if (req.headers.origin !== origin || req.headers["x-review-token"] !== token) {
          return json(403, { error: "Open the review page directly to save corrections." });
        }
        const inventory = await readJson(join(run, "inventory.json"), null);
        if (!inventory?.photos.some((entry) => entry.id === review[1])) return json(404, { error: "Unknown photograph." });
        let label;
        try { label = cleanLabel(await payload(req)); }
        catch (error) { return json(400, { error: error.message }); }
        const save = writes.then(async () => {
          const truth = await readJson(truthPath, { version: 1, labels: {} });
          truth.labels[review[1]] = label;
          await writeJson(truthPath, truth);
        });
        writes = save.catch(() => {});
        await save;
        return json(200, label);
      }
      return json(404, { error: "Unknown route." });
    } catch {
      return json(500, { error: "The local review data could not be read or saved." });
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  console.log(`Aura review: ${origin}\nGround truth: ${truthPath}`);
  return server;
}
