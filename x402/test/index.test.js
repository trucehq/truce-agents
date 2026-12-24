import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DISPUTE, disputeSchema, declareDisputeExtension, disputeResourceServerExtension, disputeExtension, toMandate,
  readSettlement, readDisputeTerms, withReceipts, openPaymentDispute, answerPaymentDispute,
} from "../src/index.js";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
const settle = { success: true, transaction: "0xabc", network: "eip155:8453", payer: "0x857b" };

test("extension has the x402 v2 shape: info and schema", () => {
  const e = disputeExtension({ contact: "ops@seller.ai", notifyUrl: "https://seller.ai/truce" });
  assert.deepEqual(Object.keys(e), [DISPUTE]);
  assert.deepEqual(Object.keys(e.dispute), ["info", "schema"]);
  assert.equal(e.dispute.info.provider, "trucehq");
  assert.equal(e.dispute.info.binding, false);
  assert.equal(e.dispute.info.open, "https://trucehq.com/api/agent-disputes");
  assert.equal(e.dispute.info.notify, "https://seller.ai/truce");
  assert.equal(e.dispute.schema, disputeSchema);
  for (const k of Object.keys(e.dispute.info)) assert.ok(k in disputeSchema.properties, k);
  for (const k of disputeSchema.required) assert.ok(k in e.dispute.info, k);
  assert.throws(() => disputeExtension({}));
  assert.deepEqual(declareDisputeExtension({ contact: "a@b.co" }), disputeExtension({ contact: "a@b.co" }).dispute);
  assert.equal(disputeResourceServerExtension.key, "dispute");
});

test("reads dispute terms written by version 0.1 (fields directly on the key)", async () => {
  const pr = { x402Version: 2, accepts: [], extensions: { dispute: { provider: "trucehq", contact: "old@b.co" } } };
  const res = new Response(JSON.stringify(pr), { status: 402 });
  assert.equal((await readDisputeTerms(res)).contact, "old@b.co");
  assert.equal(await readDisputeTerms(new Response("{}", { status: 402 })), null);
});

test("mandate short forms become the shape Truce reads", () => {
  assert.deepEqual(toMandate({ min_refund_usd: 6 }), { role: "payee", limit_usd: 6 });
  assert.deepEqual(toMandate({ max_refund_usd: 20, auto_accept: true }), { auto_accept: true, role: "payer", limit_usd: 20 });
  assert.deepEqual(toMandate({ role: "payee", limit: 5, currency: "eur" }), { role: "payee", limit: 5, currency: "eur" });
  assert.deepEqual(toMandate(), {});
});

test("reads v2 and v1 settlement headers", () => {
  assert.deepEqual(readSettlement(new Response("", { headers: { "PAYMENT-RESPONSE": b64(settle) } })), settle);
  assert.deepEqual(readSettlement(new Response("", { headers: { "X-PAYMENT-RESPONSE": b64(settle) } })), settle);
  assert.equal(readSettlement(new Response("")), null);
});

test("reads dispute terms from 402 header", async () => {
  const pr = { x402Version: 2, accepts: [], extensions: disputeExtension({ contact: "a@b.co" }) };
  const res = new Response("", { status: 402, headers: { "PAYMENT-REQUIRED": b64(pr) } });
  assert.equal((await readDisputeTerms(res)).contact, "a@b.co");
});

test("keeps receipts of paid calls only", async () => {
  const f = withReceipts(async (u) => new Response("ok", { headers: u.includes("paid") ? { "PAYMENT-RESPONSE": b64(settle) } : {} }));
  await f("https://x.ai/paid");
  await f("https://x.ai/free");
  assert.equal(f.receipts.length, 1);
  assert.equal(f.receipts[0].transaction, "0xabc");
});

test("open requires authorizedBy and notifies seller", async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push([url, JSON.parse(init.body)]);
    return new Response(JSON.stringify({ invite_code: "inv123", key: "tak_x" }), { status: 201 });
  };
  const receipt = { ...settle, url: "https://x.ai/paid", status: 500, at: "now" };
  await assert.rejects(() => openPaymentDispute({ receipt, amountUsd: 12, statement: "s", wants: "w", fetchImpl: fake }));
  const out = await openPaymentDispute({
    receipt, amountUsd: 12, statement: "Paid, got a 500", wants: "Refund $12", authorizedBy: "Sam Lee",
    sellerTerms: { notify: "https://seller.ai/truce", refundPolicy: "Refund on 5xx" }, fetchImpl: fake,
  });
  assert.equal(out.invite_code, "inv123");
  assert.equal(out.seller_notified, true);
  assert.equal(calls[0][1].authorization.by, "Sam Lee");
  assert.match(calls[0][1].evidence, /0xabc/);
  assert.deepEqual(calls[0][1].refs, { tx_hash: "0xabc", network: "eip155:8453" });
  assert.equal(calls[1][1].invite_code, "inv123");
});

test("seller answers via callback", async () => {
  const fake = async (url, init) => new Response(JSON.stringify({ status: "proposed", body: JSON.parse(init.body) }), { status: 201 });
  const out = await answerPaymentDispute({ invite_code: "inv123", transaction: "0xabc", network: "eip155:8453" },
    async () => ({ statement: "We served it", wants: "No refund", authorizedBy: "Seller ops" }), { fetchImpl: fake });
  assert.equal(out.answered, true);
  assert.equal(out.body.authorization.by, "Seller ops");
  const out2 = await answerPaymentDispute({ invite_code: "inv123", transaction: "0xabc", network: "eip155:8453" },
    async () => ({ statement: "s", wants: "w", authorizedBy: "Seller ops", mandate: { max_refund_usd: 20 } }), { fetchImpl: fake });
  assert.deepEqual(out2.body.mandate, { role: "payer", limit_usd: 20 });
});
