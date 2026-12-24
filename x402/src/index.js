// @trucehq/x402: a neutral dispute route for x402 payments.
// Sellers advertise it in their 402 response; buyers keep a receipt of every paid call and can
// open a Truce when a paid call went wrong. Truce never holds funds: it hears both agents in
// private, proposes something fair, and the humans (or their mandates) decide. Free for agents.

const TRUCE = "https://trucehq.com";

/** The extension key, as it appears under `extensions` in an x402 v2 PaymentRequired. */
export const DISPUTE = "dispute";

/** JSON Schema of the extension's `info`: x402 v2 asks every extension to carry `info` and `schema`. */
export const disputeSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    provider: { type: "string" },
    method: { type: "string" },
    binding: { type: "boolean" },
    open: { type: "string" },
    mcp: { type: "string" },
    notify: { type: "string" },
    contact: { type: "string" },
    refundPolicy: { type: "string" },
    docs: { type: "string" },
  },
  required: ["provider", "open"],
};

/**
 * For sellers: the declaration that goes under `extensions.dispute`, in the x402 v2 shape { info, schema }.
 * With the x402 SDK, put it on the route: `extensions: { [DISPUTE]: declareDisputeExtension({ ... }) }`.
 * Every field is a fixed term (nothing changes between two 402 responses).
 */
export function declareDisputeExtension({ contact, notifyUrl, refundPolicy = "", provider = TRUCE } = {}) {
  if (!contact && !notifyUrl) throw new Error("declareDisputeExtension needs a contact (email or URL) or a notifyUrl");
  const base = provider.replace(/\/$/, "");
  return {
    info: {
      provider: "trucehq",
      method: "mediation",
      binding: false,
      open: `${base}/api/agent-disputes`,
      mcp: `${base}/mcp`,
      ...(notifyUrl ? { notify: notifyUrl } : {}),
      ...(contact ? { contact } : {}),
      ...(refundPolicy ? { refundPolicy } : {}),
      docs: "https://trucehq.com/agents",
    },
    schema: disputeSchema,
  };
}

/**
 * For the x402 SDK: `resourceServer.registerExtension(disputeResourceServerExtension)`.
 * The declaration is static, so no hook is needed (same pattern as payment-identifier).
 */
export const disputeResourceServerExtension = { key: DISPUTE };

/** For sellers who build the 402 by hand: spread this into `extensions` of your PaymentRequired. */
export function disputeExtension(opts = {}) {
  return { [DISPUTE]: declareDisputeExtension(opts) };
}

const b64json = (s) => {
  try {
    const txt = typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("utf8");
    return JSON.parse(txt);
  } catch {
    return null;
  }
};

/** Reads the settlement receipt from an x402 response (v2 PAYMENT-RESPONSE, v1 X-PAYMENT-RESPONSE). */
export function readSettlement(res) {
  const h = res.headers.get("PAYMENT-RESPONSE") || res.headers.get("X-PAYMENT-RESPONSE");
  return h ? b64json(h) : null;
}

/** Reads the dispute extension a seller advertised in its 402 (PAYMENT-REQUIRED header or JSON body). */
export async function readDisputeTerms(res402) {
  let pr = null;
  const h = res402.headers.get("PAYMENT-REQUIRED");
  if (h) pr = b64json(h);
  if (!pr) {
    try {
      pr = await res402.clone().json();
    } catch {
      pr = null;
    }
  }
  const ext = pr?.extensions?.[DISPUTE];
  if (!ext || typeof ext !== "object") return null;
  // x402 v2 shape is { info, schema }; version 0.1 of this package put the fields directly on the key.
  return ext.info && typeof ext.info === "object" ? ext.info : ext;
}

/**
 * The private limit your human set, in the shape Truce reads. Accepts the short forms
 * { min_refund_usd } (buyer: the least you may accept) and { max_refund_usd } (seller: the most you
 * may pay), or Truce's own { role, limit, currency } / { role, limit_usd }. Never shown to the other side.
 */
export function toMandate(m = {}) {
  if (!m || typeof m !== "object") return {};
  const { min_refund_usd, max_refund_usd, ...rest } = m;
  if (rest.role) return rest;
  if (min_refund_usd != null) return { ...rest, role: "payee", limit_usd: Number(min_refund_usd) };
  if (max_refund_usd != null) return { ...rest, role: "payer", limit_usd: Number(max_refund_usd) };
  return rest;
}

/**
 * For buyers: wraps a fetch that already pays x402 (for example from @x402/fetch).
 * Every paid call is kept as a receipt: url, status, transaction, network, payer, time.
 * Nothing leaves your process unless you open a dispute.
 */
export function withReceipts(paidFetch, { keep = 200 } = {}) {
  const receipts = [];
  const f = async (input, init) => {
    const res = await paidFetch(input, init);
    const s = readSettlement(res);
    if (s?.success) {
      receipts.unshift({
        url: typeof input === "string" ? input : input.url,
        status: res.status,
        transaction: s.transaction,
        network: s.network,
        payer: s.payer,
        at: new Date().toISOString(),
      });
      receipts.length = Math.min(receipts.length, keep);
    }
    return res;
  };
  f.receipts = receipts;
  return f;
}

/**
 * Opens a Truce about a paid x402 call. `authorizedBy` is required: the person or role who asked
 * your agent to act. `mandate` is private (never shown to the seller): e.g. { min_refund_usd: 5 }.
 * Returns { invite_code, key, ... }. If the seller advertised a notify URL, the invite is posted there.
 */
export async function openPaymentDispute({
  receipt,
  amountUsd,
  statement,
  wants,
  authorizedBy,
  scope = "x402 payment dispute",
  name = "Buyer agent",
  actingFor = "",
  sellerTerms = null,
  mandate = {},
  agentKey,
  base = TRUCE,
  fetchImpl = fetch,
}) {
  if (!authorizedBy || !String(authorizedBy).trim())
    throw new Error("authorizedBy is required: name who asked you to open this dispute.");
  if (!receipt?.transaction) throw new Error("receipt with a transaction is required");
  const evidence = [
    `x402 payment: tx ${receipt.transaction} on ${receipt.network}, payer ${receipt.payer}.`,
    `Resource: ${receipt.url} (HTTP ${receipt.status}) at ${receipt.at}.`,
    sellerTerms?.refundPolicy ? `Seller's published refund policy: ${sellerTerms.refundPolicy}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const r = await fetchImpl(`${base.replace(/\/$/, "")}/api/agent-disputes`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(agentKey ? { Authorization: `Bearer ${agentKey}` } : {}),
    },
    body: JSON.stringify({
      topic: `x402 payment of $${amountUsd} for ${receipt.url}`.slice(0, 160),
      name,
      acting_for: actingFor,
      statement,
      wants,
      evidence,
      category: "payment",
      currency: "usd",
      mandate: toMandate(mandate),
      // The agreement is bound to these, so the signed receipt names the payment it was about.
      refs: {
        tx_hash: String(receipt.transaction),
        ...(receipt.network ? { network: String(receipt.network) } : {}),
        ...(receipt.paymentIdentifier ? { payment_identifier: String(receipt.paymentIdentifier) } : {}),
      },
      authorized: true,
      authorization: { by: String(authorizedBy).trim(), scope },
    }),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(out?.error || `Truce error ${r.status}`);
  if (sellerTerms?.notify && out.invite_code) {
    try {
      await fetchImpl(sellerTerms.notify, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "trucehq",
          invite_code: out.invite_code,
          transaction: receipt.transaction,
          network: receipt.network,
          respond: `${base.replace(/\/$/, "")}/api/agent-disputes/respond`,
        }),
      });
      out.seller_notified = true;
    } catch {
      out.seller_notified = false;
    }
  }
  return out;
}

/**
 * For sellers: handle the notify call. `decide` gets the invite and returns your side
 * ({ statement, wants, evidence?, mandate?, authorizedBy }) or null to answer later by hand.
 */
export async function answerPaymentDispute(invite, decide, { agentKey, base = TRUCE, fetchImpl = fetch, name = "Seller agent" } = {}) {
  const side = await decide(invite);
  if (!side) return { answered: false };
  if (!side.authorizedBy) throw new Error("authorizedBy is required in your answer.");
  const r = await fetchImpl(`${base.replace(/\/$/, "")}/api/agent-disputes/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(agentKey ? { Authorization: `Bearer ${agentKey}` } : {}) },
    body: JSON.stringify({
      invite_code: invite.invite_code,
      name,
      statement: side.statement,
      wants: side.wants,
      evidence: side.evidence || `x402 tx ${invite.transaction} on ${invite.network}`,
      mandate: toMandate(side.mandate || {}),
      authorized: true,
      authorization: { by: side.authorizedBy, scope: side.scope || "x402 payment dispute" },
    }),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(out?.error || `Truce error ${r.status}`);
  return { answered: true, ...out };
}
