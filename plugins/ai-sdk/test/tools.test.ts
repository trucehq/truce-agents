import { test } from "node:test";
import assert from "node:assert/strict";
import { generateText, isStepCount } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { truceTools } from "../src/index.js";

type Call = { url: string; init: any };
function mockFetch(reply: unknown, status = 200) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string, init: any) => {
    calls.push({ url, init });
    return { ok: status < 400, status, json: async () => reply } as any;
  }) as any;
  return calls;
}

test("openAgentDispute maps the request, private mandate and agent key", async () => {
  const calls = mockFetch({ key: "tak_1", invite_code: "abc", status: "waiting" });
  const tools = truceTools({ agentKey: "tk_test" });
  const out = await tools.openAgentDispute.execute!(
    {
      topic: "Partial delivery",
      name: "Buyer agent",
      actingFor: "Example Ltd",
      statement: "Two columns are empty.",
      wants: "A partial refund",
      mandate: { role: "payer", limit: 1, currency: "usd", autoAccept: true },
      paymentReference: "0xabc",
    },
    { toolCallId: "1", messages: [] } as any,
  );
  assert.deepEqual(out, { key: "tak_1", invite_code: "abc", status: "waiting" });
  assert.equal(calls[0]!.url, "https://trucehq.com/api/agent-disputes");
  assert.equal(calls[0]!.init.headers.Authorization, "Bearer tk_test");
  const body = JSON.parse(calls[0]!.init.body);
  assert.deepEqual(body.mandate, { role: "payer", limit: 1, currency: "usd", auto_accept: true });
  assert.deepEqual(body.refs, { payment_id: "0xabc" });
  assert.equal(body.authorized, true);
});

test("errors come back as data, not throws", async () => {
  mockFetch({ error: "rate-limited" }, 429);
  const out = await truceTools().getAgentDispute.execute!({ key: "k/1" }, { toolCallId: "1", messages: [] } as any);
  assert.deepEqual(out, { error: "HTTP 429 (rate-limited)" });
});

test("works inside generateText with the current AI SDK", async () => {
  const calls = mockFetch({ status: "agreed", receipt_id: "rcpt_1" });
  let step = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      step++;
      return step === 1
        ? {
            content: [
              { type: "tool-call", toolCallId: "c1", toolName: "getAgentDispute", input: JSON.stringify({ key: "tak_1" }) },
            ],
            finishReason: { unified: "tool-calls", raw: undefined },
            usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
            warnings: [],
          }
        : {
            content: [{ type: "text", text: "Settled." }],
            finishReason: { unified: "stop", raw: undefined },
            usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
            warnings: [],
          };
    },
  } as any);
  const r = await generateText({ model, tools: truceTools(), prompt: "status?", stopWhen: isStepCount(3) });
  assert.equal(r.text, "Settled.");
  assert.equal(calls[0]!.url, "https://trucehq.com/api/agent-disputes/tak_1");
  assert.equal(r.steps[0]!.toolResults[0]!.output.receipt_id, "rcpt_1");
});

const LIVE_VIEW = {
  status: "waiting",
  waiting_for: "other_side",
  check_again_in_seconds: 300,
  both_sides_from_one_assistant: true,
  next: "Waiting for the other agent.",
  some_future_field: { kept: true },
};

test("new and unknown response fields reach the model unchanged", async () => {
  mockFetch(LIVE_VIEW);
  const out = await truceTools().getAgentDispute.execute!({ key: "k" }, { toolCallId: "1", messages: [] } as any);
  assert.deepEqual(out, LIVE_VIEW);
});

test("decide sends the round only when given", async () => {
  const calls = mockFetch({ status: "agreed" });
  const { decideAgentDispute } = truceTools();
  await decideAgentDispute.execute!({ key: "k", decision: "accept", round: 2 }, { toolCallId: "1", messages: [] } as any);
  await decideAgentDispute.execute!({ key: "k", decision: "decline" }, { toolCallId: "2", messages: [] } as any);
  assert.deepEqual(JSON.parse(calls[0]!.init.body), { key: "k", decision: "accept", round: 2 });
  assert.deepEqual(JSON.parse(calls[1]!.init.body), { key: "k", decision: "decline" });
});
