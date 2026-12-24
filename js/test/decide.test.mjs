import assert from "node:assert/strict";
import test from "node:test";
import { Truce, TruceError } from "../src/index.js";

function mockFetch(t, status = 200) {
  return t.mock.method(globalThis, "fetch", async () =>
    new Response(status === 409 ? '{"error":"stale round"}' : "{}", { status }));
}

test("decide preserves legacy requests", async t => {
  const fetch = mockFetch(t);
  const client = new Truce();
  await client.decide({ key: "k", decision: "accept" });
  await client.decide({ key: "k", decision: "change", note: "later" });
  assert.deepEqual(fetch.mock.calls.map(call => JSON.parse(call.arguments[1].body)), [
    { key: "k", decision: "accept", note: "" },
    { key: "k", decision: "change", note: "later" },
  ]);
});

for (const decision of ["accept", "change", "decline"]) {
  test(`decide sends the reviewed round for ${decision}`, async t => {
    const fetch = mockFetch(t);
    const body = { key: "k", decision, note: "memo", round: 2 };
    await new Truce().decide(body);
    const [url, options] = fetch.mock.calls[0].arguments;
    assert.equal(url, "https://trucehq.com/api/agent-disputes/decide");
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body), body);
  });
}

test("decide surfaces a stale round without retrying", async t => {
  const fetch = mockFetch(t, 409);
  await assert.rejects(new Truce().decide({ key: "k", decision: "accept", round: 1 }),
    error => error instanceof TruceError && error.status === 409 && /stale round/.test(error.message));
  assert.equal(fetch.mock.callCount(), 1);
});
