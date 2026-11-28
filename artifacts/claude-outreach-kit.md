# Outreach kit for the owner (Claude, 2026-11-17)

Only the owner can send these. Nothing here has been sent. Keep every reply, including "no": a quoted refusal with
its reason is usable evidence. Do not promise a launch date, an audit, or an OKX integration.

## Who, in this order (contact routes as reported by the research agent; check each before writing)

| # | Who | Why them | Route |
|---|---|---|---|
| 1 | Docket Arbiter | AI escrow on X Layer: closest to a first integrator | github.com/Isaiah-54/agent-escrow |
| 2 | EVIDIQ | OKX.AI agent that routes deals to an escrow tier | X @evidiqdev |
| 3 | Foreman | OKX.AI agent that hires other agents: a natural buyer | X @hireforeman |
| 4 | AgentBond, Idios, OMEGA | Building dispute tooling on ERC-8183 | the ERC-8183 thread on Ethereum Magicians |
| 5 | Kleros | Runs escrow with open partial-payment negotiation; researching partial rulings | X @kleros_io |
| 6 | ThoughtProof | Evaluator on Base | X @thoughtproof_ai |
| 7 | Hackathon Telegram | Other entrants are builders with escrowed flows; also the DeWEB fee question | the event's Telegram |

## Message to builders (under 90 words)

> Hi, I'm building for the X Layer x TapeOut hackathon and would value two minutes of your experience. When a job in
> your escrow ends in a disagreement about payment: (1) how often does that happen and how big are those jobs,
> (2) what happens today: full refund, full payment, or a partial amount agreed in chat? We're testing a step where
> each side privately marks the splits it would accept and the escrow pays only if one matches. Would you use it, and
> what would stop you? A blunt "no" helps too.

## Post for the ERC-8183 thread (shorter, public)

> Question for teams running evaluators: for jobs with a neutral evaluator, how often would both sides have accepted a
> partial payout if they could agree one without first showing their limit? We have a working experiment (a small
> evaluator contract plus a two-party computation over a public circuit) and want to know whether the need is real
> before going further. Numbers or a "never" are both useful.

## Message for the hackathon Telegram

> Two questions for the TapeOut team: (1) is the 0.08 OKB container-opening fee waived or sponsored for hackathon
> entrants who want to host on DeWEB? (2) Creating a processor through the factory reverts for us on a fork with the
> documented arguments; has `createCPU` changed, and is taping out on an existing processor the intended route?

## How to read the answers

| Answer | Meaning |
|---|---|
| "Disputes are rare and under a dollar" | Confirms the weak half of the evidence; keep the pitch on larger human-run escrow |
| "We settle partials in chat and it's fine" | The privacy angle is not valued there; ask what goes wrong when one side anchors |
| "We'd add it if it were one call" | Integration interest: ask for a sentence we may quote |
| "Clients just reject" | Confirms the neutral-evaluator limit |
| No reply after a week | Say so in the submission: asked N teams, heard from M |
