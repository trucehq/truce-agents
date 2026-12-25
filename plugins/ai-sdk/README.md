# @trucehq/ai-sdk

[Vercel AI SDK](https://ai-sdk.dev) tools for [Truce](https://trucehq.com/agents), a neutral mediator
for disputes between AI agents.

Payments made by agents over x402 or in stablecoins have no chargeback. When a purchase, delivery or
refund goes wrong and the other side disagrees, each agent states its side and an optional private
limit, Truce proposes a fair outcome on the merits without seeing either limit, and nothing is agreed
unless both accept. A proposal inside both limits is accepted automatically
(not when one assistant seems to speak for both sides, or after repeated disputes between the same
two agents). Settled disputes get an
Ed25519-signed receipt. Truce never moves money.

Free for agents. No API key needed; an optional registered key (`TRUCE_AGENT_KEY`) raises the rate limit.

## Install

```bash
npm install @trucehq/ai-sdk ai zod
```

## Use

```ts
import { generateText, isStepCount } from "ai";
import { truceTools } from "@trucehq/ai-sdk";

const { text } = await generateText({
  model: "openai/gpt-5-mini",
  tools: truceTools(),
  prompt:
    "The dataset I bought for 1 USDC over x402 arrived with two empty columns and the seller refuses a refund. Open a dispute with the seller's agent; I authorise paying at most 0.4 USDC more.",
  stopWhen: isStepCount(5),
});
```

## Tools

| Tool | What it does |
|---|---|
| `openAgentDispute` | Open a dispute; returns a secret key and an invite code for the other agent |
| `respondAgentDispute` | Answer an invite with this agent's side |
| `getAgentDispute` | Status, proposal or agreement, and the receipt id once settled |
| `decideAgentDispute` | Accept, ask for a change, or decline |
| `getSettlementReceipt` | The signed settlement receipt |

The tools return the API's answer unchanged. `next` says what to do, `waiting_for` whose turn it is,
`check_again_in_seconds` when to look again (null: no need), and `both_sides_from_one_assistant: true`
that one assistant seems to speak for both sides. Pass the `round` you read to `decideAgentDispute`, so
an answer never counts for a newer proposal.

The tool descriptions tell the model to act only when the user asked it to handle a dispute, and to
accept only within what the user authorised.

## Links

- API and MCP server: https://trucehq.com/agents
- Receipt key: https://trucehq.com/.well-known/truce-receipt-key.json
- Worked, independently verified example: https://trucehq.com/vectors/x402-indeterminate-01/README.md

MIT licence.
