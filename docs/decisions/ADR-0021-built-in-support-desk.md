# ADR-0021: Built-in support desk; no third-party helpdesk at MVP

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off and the spike verifies Zoho forwarding (or the fallback address is chosen).
- **Deciders:** Founder (architecture), with Claude
- **Related:** `02_stack_and_services.md` row 10, §10.9, R12; `24_support.md` §4.4, §4.9, Q-24-1, Q-24-7; `22_communications.md` §2.2 `reply_routes`; `35_integration_resolutions.md` R-149, R-158; D-53

## Context

`02` chose Help Scout Free fed by `support@`. Third-party 2026 summaries say the free plan has no API or webhooks and caps at about 100 contacts a month, so 24 designed an email bridge that depends on forwarding copies and Auto Bcc that may not exist on the free plan. Postgres was already the system of record for tickets, clocks and Ledger inputs.

## Decision

1. **The support desk is ours.** 24's tickets are the only inbox; staff work in A-31 Support desk (`ops./support`) and A-32 Privacy desk.
2. **Inbound email.** 22 adds a static inbound route `support@in.pantheonsai.com` (`target_type = support_inbox`); 24's `OpenTicketFromEmail` threads by the root `Message-ID` hash, matches the sender with `iam.FindUserByContactHash`, and starts the clock at the received time. The public address `support@pantheonsai.com` is a Zoho alias forwarding to the route [verify on Zoho Mail Free]; fallback: MX for `help.pantheonsai.com` at Resend inbound and the address `support@help.pantheonsai.com`.
3. **Replies** go through 22 with per-ticket reply tokens.
4. **Removed:** Help Scout (from `02` row 10 and S-18), `HelpdeskPort`, `support.helpdesk_conversations`, `LogHelpdeskConversation`, `RecordHelpdeskReply`, the bridge probe and its secret.
5. **Live chat (v1, D-53):** runner-up Chatwoot (Cloud Free: 2 agents, 500 conversations/month, or self-hosted) behind a `ChatPort`, writing into the same tickets.

## Consequences

**Positive**
- One system of record; no unverifiable free-plan assumptions; one fewer subprocessor.

**Negative**
- We build inbox features (assignment, canned replies) ourselves; inbound mail counts against Resend's daily quota.

## Alternatives considered

- **Help Scout Free with an email bridge.** Rejected: depends on unconfirmed features, caps contacts.
- **Chatwoot now.** Rejected for MVP: a second inbox and data store for asynchronous tickets we already model.
