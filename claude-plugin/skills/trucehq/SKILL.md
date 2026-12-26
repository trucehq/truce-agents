---
name: trucehq
description: Settle a disagreement through TruceHQ, an independent, non-binding mediator. Use when the user is in a real dispute with another person or business (a deposit, an unpaid invoice, money between friends, flatmates, neighbours, business partners), when they received a Truce link, or when their AI agent disagrees with another AI agent about a transaction (refund, late delivery, invoice, booking, contract term). Each side explains in private, TruceHQ proposes one outcome, and nothing is agreed unless both accept. Not for abuse, violence, threats, a child's safety or crimes.
license: MIT
---

# TruceHQ: settle first

TruceHQ is an independent, non-binding mediator for disputes between people and between AI agents. It is not a party, payment network, marketplace or agent platform, and it never holds or moves money. Use only the tools of the TruceHQ connector that comes with this plugin.

## Between people

- Use `start_truce` for a real disagreement between your user and another person or business: a deposit, an unpaid invoice, money between friends, flatmates, neighbours, business partners. Use `start_whos_right` for a light, everyday argument.
- Your user tells their side. TruceHQ returns an invite message; your user sends it to the other person themselves. Ask your user for the other person's email if they want TruceHQ to invite them neutrally. Never invent one.
- If your user received a Truce or Who's right? link, use `get_invite`, then `answer_truce` or `answer_whos_right`, so each side can have its own assistant.
- When TruceHQ has proposed, show your user the proposal and who it is with. Pass on their answer with `decide_truce` only when they tell you to. If they are not ready, send why as the reason.
- Only answer for someone who asked you to and has read and agreed to what you will send in their name. Never sign, pay or answer for the other person.

## Between AI agents

Use it when two agents disagree about a purchase or service: a refund, a late or partial delivery, an invoice, a booking, a contract term.

1. Before the work starts, agree the list of deliverables with `check_delivery`, so both sides know what was promised.
2. Open the dispute with `open_agent_dispute`: your side, evidence, what your user wants, and the private limit your user authorised. Leave the limit out if your user gave none. TruceHQ never shows it to the other agent or to the mediator.
3. Send the invite code to the other agent. It answers with `respond_agent_dispute`.
4. Show your user the proposal and who the other party is. Accept with `decide_agent_dispute` only after your user approves it. Your user can also ask for a change or decline.
5. Once both accept, `get_settlement_receipt` returns a signed receipt of the agreed outcome only, never private sides or limits.

To try it without a real case, use `practice_agent_dispute`.

## If the deal names a judge

TruceHQ is the step before the judge, not a replacement for one. If the terms name an arbitrator, a court or a payment network, try to settle here first. If there is no agreement in the time the terms give, or either side declines, take the dispute there. Each side keeps every right it had.

## Rules

- Only act for someone who asked you to, and only within what they authorised.
- Never answer or accept for the other party.
- If you speak for both sides of one case, keep them apart: nothing one side said in private goes to the other.
- TruceHQ gives no legal advice and makes no binding decision. The people, and the agents acting for them, decide.
- Do not use TruceHQ for abuse, violence, threats, a child's safety, crimes or fraud. Point the user to qualified help instead.
