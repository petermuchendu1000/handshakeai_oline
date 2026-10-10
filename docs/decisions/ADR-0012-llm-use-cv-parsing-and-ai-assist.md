# ADR-0012: LLM use — CV parsing and AI assist on Cloudflare Workers AI

- **Status:** Accepted (10 Oct 2026). Live use of any model is still gated on D-43 (vendor terms signed off).
- **Deciders:** Founder, with Claude
- **Related:** `11_practitioner_profile.md` (CV import, AI-assist summaries), `12_vetting_qualification.md` (AI summary labelled, never decides), `24_support.md` (AI-drafted answers, source-cited), `02_stack_and_services.md`, `30_security_privacy_compliance.md` (C15), CLAUDE.md principles 5 and C8; ADR-0031

## Context

Three places need a language model: parsing an uploaded CV into editable fields (E-02), drafting an assist summary for an admission reviewer (A-02/A-03), and drafting a support answer (A-31). All three are **assistive only**: a human edits or decides, and the output is labelled as AI-assisted (C8). None may train a vendor's model on practitioner data (C15).

The founder supplied Cloudflare Workers AI credentials. No Anthropic API key was supplied.

## Decision

1. **Provider: Cloudflare Workers AI**, through the `TextGenerationPort` / `CvParser` ports. The platform already runs on Cloudflare, so this adds no new vendor, no new data-processor agreement beyond the existing Cloudflare one, and no new egress.
2. **CV parsing is two calls:**
   - `POST /accounts/{id}/ai/tomarkdown` converts the uploaded document to Markdown.
   - `POST /accounts/{id}/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast` extracts fields with `response_format: {type: 'json_schema'}`.
3. **Why that model:** it is on Cloudflare's structured-output (JSON mode) support list, which the extraction depends on; 24k context fits a long CV; cost is about $0.29 per million input tokens and $2.25 per million output tokens, with a free allowance of 10,000 neurons a day; and Cloudflare's policy states customer content is not used to train models, which is what C15 requires. A live call was made against the account and succeeded.
4. **No-training is enforced in code, not trusted.** The adapter exposes a `noTrainingTerms` flag and the CV parse job **refuses to run** unless it is set. If the terms change, the job stops rather than leaking data.
5. **Fail closed, never fail silently.** With no Workers AI token configured, CV parsing is unavailable and the practitioner types their profile by hand; nothing is fabricated. Every parsed field is editable and labelled AI-assisted.
6. **An AI output never decides.** Admission, vetting, standing and pay decisions require a named human and a Decision Record (C8). A support draft cannot stop a clock or send itself.
7. **Anthropic models are not used** in the product at present. If an Anthropic key is supplied later, it plugs into the same port; this ADR is then amended rather than replaced.

## Consequences

**Positive**
- One fewer vendor, one fewer data-processing agreement, and no practitioner data leaving the existing Cloudflare boundary.
- Cheap enough to sit inside the free allowance during the beta.
- The no-training guarantee is enforced by a code gate with a test, not by a promise.

**Negative**
- Extraction quality from an open-weight model is below a frontier model's; the profile builder's editable-field design absorbs that, but expect more practitioner correction.
- Tied to Cloudflare's model catalogue; a model retirement means re-evaluating and re-testing.

## Alternatives considered

- **Anthropic API:** better extraction, but no key was supplied, and it adds a vendor and a DPA (D-43).
- **No LLM, manual entry only:** honest and cheapest, but the CV import step is a major part of the application experience. Retained as the automatic fallback when no token is configured.
