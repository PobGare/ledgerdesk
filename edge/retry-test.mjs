import assert from "node:assert/strict";
import { visitorProof, VisitorError } from "../src/visitor.ts";

const token = ["v1", "1700000000", "a".repeat(64), "b".repeat(64)].join(".");
async function scenario(sequence, expected) {
  let calls = 0;
  const result = visitorProof(async (url, options) => {
    assert.equal(url, "https://ledgerdesk-visitor.9poblox.workers.dev/proof");
    assert.equal(options.credentials, "omit");
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, "error");
    const item = sequence[calls++];
    if (item === "offline") throw new TypeError();
    if (item === "bad") return new Response("<html>");
    return new Response(token, { status: item });
  }, async () => {});
  if (expected) assert.equal(await result, token);
  else await assert.rejects(result, VisitorError);
  assert.equal(calls, sequence.length);
}
await scenario([200], true);
await scenario(["offline", 503, 200], true);
await scenario([408, 200], true);
await scenario(["offline", "offline", "offline"], false);
await scenario([403], false);
await scenario([429], false);
await scenario(["bad"], false);
console.log("7 visitor verification checks passed");
