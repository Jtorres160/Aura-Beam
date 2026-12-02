import assert from "node:assert/strict";
import test from "node:test";
import { browserOptions, redactImageData, serverOptions } from "@/lib/observability/sentry-options";

test("Sentry strips image bytes and pricing tokens from nested events and breadcrumbs", () => {
  const image = "data:image/png;base64,AAAAAA==";
  const url = "https://www.pricecharting.com/api/product?t=secret-token&id=123";
  const event = { message: image, extra: { url, deep: { a: { b: { c: { d: { e: { image } } } } } } } };
  for (const options of [serverOptions("https://example.org/1"), browserOptions("https://example.org/1")]) {
    const serialized = JSON.stringify(options.beforeSend?.(event as never, {} as never));
    assert.doesNotMatch(serialized, /AAAAAA|secret-token/);
    assert.match(serialized, /image redacted|omitted: depth limit/);
    const crumb = JSON.stringify(options.beforeBreadcrumb?.({ message: image } as never, {} as never));
    assert.doesNotMatch(crumb, /AAAAAA/);
    assert.equal(options.sendDefaultPii, false);
    assert.equal(options.tracesSampleRate, 0);
  }
  assert.equal(redactImageData(image, 7), "[omitted: depth limit]");
});
