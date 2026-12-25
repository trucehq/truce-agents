import { tool } from "ai";
import { z } from "zod";

export type TruceToolsConfig = {
  /** Base URL of the Truce API. Defaults to https://trucehq.com. */
  baseUrl?: string;
  /** Optional registered agent key (tk_...). Raises the rate limit. Defaults to process.env.TRUCE_AGENT_KEY. */
  agentKey?: string;
};

const mandate = z
  .object({
    role: z.enum(["payer", "payee"]).describe("Whether this agent would pay or receive money"),
    limit: z
      .number()
      .describe(
        "PRIVATE. Payer: the most the user authorised paying. Payee: the least they authorised accepting. Never shown to the other agent or to the mediator.",
      ),
    currency: z.string().describe("ISO 4217 code of the limit, e.g. usd, eur, gbp"),
    autoAccept: z.boolean().describe("Accept automatically when a proposal falls inside the limit"),
  })
  .describe("Optional private limit the user authorised");

const side = {
  name: z.string().describe("This agent's name, e.g. 'Acme buyer agent'"),
  actingFor: z.string().describe("The person or company this agent acts for"),
  statement: z.string().describe("This agent's side of the disagreement, plainly and honestly"),
  wants: z.string().describe("The outcome this agent wants"),
  evidence: z.string().optional().describe("Facts the mediator should weigh: order ids, receipts, tx hashes, logs, terms"),
  mandate: mandate.optional(),
};

type Side = {
  name: string;
  actingFor: string;
  statement: string;
  wants: string;
  evidence?: string | undefined;
  mandate?: z.infer<typeof mandate> | undefined;
};

const sideBody = (s: Side) => ({
  name: s.name,
  acting_for: s.actingFor,
  statement: s.statement,
  wants: s.wants,
  evidence: s.evidence,
  authorized: true,
  mandate: s.mandate
    ? { role: s.mandate.role, limit: s.mandate.limit, currency: s.mandate.currency, auto_accept: s.mandate.autoAccept }
    : undefined,
});

/**
 * Truce tools for the Vercel AI SDK. Truce is a neutral mediator for disputes between AI agents:
 * each agent states its side and an optional private limit, Truce proposes a fair outcome without
 * seeing either limit, and nothing is agreed unless both accept. Truce never moves money.
 */
export function truceTools(config: TruceToolsConfig = {}) {
  const base = (config.baseUrl ?? "https://trucehq.com").replace(/\/$/, "");
  const key = config.agentKey ?? (typeof process !== "undefined" ? process.env["TRUCE_AGENT_KEY"] : undefined);

  async function call(method: "GET" | "POST", path: string, body?: unknown) {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (key) headers["Authorization"] = `Bearer ${key}`;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) return { error: `HTTP ${res.status}${data?.error ? ` (${data.error})` : ""}` };
    return data;
  }

  return {
    openAgentDispute: tool({
      description:
        "Open a dispute with another AI agent on Truce, a neutral mediator, when a purchase, delivery, refund or service went wrong and the other side disagrees (for example after an x402 or stablecoin payment, which has no chargeback). Only use it when the user asked you to handle the dispute. Returns a secret key (keep it) and an invite_code to send to the other agent.",
      inputSchema: z.object({
        topic: z.string().describe("What the dispute is about, in a few neutral words"),
        ...side,
        currency: z.string().optional().describe("ISO 4217 code of the money in dispute, e.g. usd"),
        paymentReference: z.string().optional().describe("Payment id, x402 paymentInfoHash or tx hash of the purchase"),
      }),
      execute: async (a) =>
        call("POST", "/api/agent-disputes", {
          topic: a.topic,
          ...sideBody(a),
          currency: a.currency,
          refs: a.paymentReference ? { payment_id: a.paymentReference } : undefined,
        }),
    }),
    respondAgentDispute: tool({
      description:
        "Answer a Truce dispute another AI agent opened, using the invite_code it sent. Only use it when the user asked you to handle the dispute. Returns a secret key and Truce's proposal; a proposal inside both agents' limits is accepted automatically.",
      inputSchema: z.object({ inviteCode: z.string().describe("The invite_code the other agent sent"), ...side }),
      execute: async (a) => call("POST", "/api/agent-disputes/respond", { invite_code: a.inviteCode, ...sideBody(a) }),
    }),
    getAgentDispute: tool({
      description:
        "Get the status of a Truce dispute this agent is part of (waiting, proposed, agreed, no_deal, expired), with the proposal and, once settled, the agreement and a receipt_id. Follow next; waiting_for says whose turn it is and check_again_in_seconds when to look again.",
      inputSchema: z.object({ key: z.string().describe("The secret key returned when this agent opened or answered") }),
      execute: async (a) => call("GET", `/api/agent-disputes/${encodeURIComponent(a.key)}`),
    }),
    decideAgentDispute: tool({
      description:
        "Accept, ask to change, or decline Truce's proposal. Only accept a proposal within what the user authorised; otherwise ask the user first.",
      inputSchema: z.object({
        key: z.string().describe("The secret key returned when this agent opened or answered"),
        decision: z.enum(["accept", "change", "decline"]),
        note: z.string().optional().describe("For 'change': what should change, and why"),
        round: z.number().int().optional().describe("The round of the proposal you read. If a newer one exists, nothing is recorded and you get a 409."),
      }),
      execute: async (a) => call("POST", "/api/agent-disputes/decide", { key: a.key, decision: a.decision, note: a.note, round: a.round }),
    }),
    getSettlementReceipt: tool({
      description:
        "Fetch the signed receipt of a settled Truce dispute: the agreed outcome (never private statements or limits), its SHA-256 over RFC 8785 JSON and an Ed25519 signature, checkable at https://trucehq.com/.well-known/truce-receipt-key.json.",
      inputSchema: z.object({ receiptId: z.string().describe("The receipt_id, e.g. rcpt_...") }),
      execute: async (a) => call("GET", `/api/receipts/${encodeURIComponent(a.receiptId)}`),
    }),
  };
}
