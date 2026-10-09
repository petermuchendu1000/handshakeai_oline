/**
 * record.VerifyCode (19 §4.4 "Looking up", §5.2; `/r/verify/:code`, M-09 tool): normalised input (00 §3.3, R-015;
 * a malformed code is `not_found` without a database hit), then `record.verify_code(code)`, which counts the lookup by
 * day and result only (REC-17). Facts only for valid, superseded and letter "valid at issue" results; revoked and
 * deleted Records return none (C15). Also the JSON variant (GetVerifyPayload) and `/r/keys.json` (GetSigningKeys).
 */
import { GetSigningKeys, GetVerifyPayload, VerifyCode } from '@pantheons/contracts/record';
import { defineQuery, ok } from '@pantheons/kernel';
import { displayCode, normaliseCode } from '../domain/verify';
import { listSigningKeys, verifyLookup, verifySignature } from '../infra/codes';
import { anyone } from './_authz';

const empty = { code: null, targetType: null, issuedAt: null, statusChangedAt: null, fingerprint: null, signingKeyRef: null, holderName: null, recordRef: null, facts: null, currentCode: null, resignedAt: null };

export const verifyCode = defineQuery(VerifyCode, {
  authorize: anyone,
  handler: async (ctx, input) => {
    const stored = normaliseCode(input.code);
    if (stored === null) return ok({ state: 'not_found' as const, ...empty });
    const r = await verifyLookup(ctx.tx, stored);
    if (r.state === 'not_found') return ok({ state: 'not_found' as const, ...empty });
    const sig = r.state === 'valid' || r.state === 'superseded' ? await verifySignature(ctx.tx, stored) : null;
    const payload = r.payload ?? null;
    return ok({
      state: r.state,
      code: r.code ? displayCode(r.code) : null,
      targetType: (r.target_type as 'record_entry' | 'reference_letter' | 'record_snapshot' | null) ?? null,
      issuedAt: r.issued_at,
      statusChangedAt: r.status_changed_at,
      fingerprint: r.fingerprint,
      signingKeyRef: sig?.signing_key_ref ?? r.signing_key_ref,
      holderName: payload && typeof payload['holder_name'] === 'string' ? (payload['holder_name'] as string) : null,
      recordRef: payload && typeof payload['record_ref'] === 'string' ? (payload['record_ref'] as string) : null,
      facts: payload ? ((payload['facts'] as Record<string, unknown> | undefined) ?? payload) : null,
      currentCode: r.current_code ? displayCode(r.current_code) : null,
      resignedAt: sig?.resigned_at ?? null,
    });
  },
});

export const getVerifyPayload = defineQuery(GetVerifyPayload, {
  authorize: anyone,
  handler: async (ctx, input) => {
    const stored = normaliseCode(input.code);
    if (stored === null) return ok(null);
    const r = await verifySignature(ctx.tx, stored);
    if (!r) return ok(null);
    return ok({ code: displayCode(r.code), state: r.state, keyRef: r.signing_key_ref, originalKeyRef: r.original_key_ref, signature: r.signature.replace(/\s+/g, ''), payload: r.payload_text, payloadSha256: r.payload_sha256, resignedAt: r.resigned_at });
  },
});

export const getSigningKeys = defineQuery(GetSigningKeys, {
  authorize: anyone,
  handler: async (ctx) =>
    ok({
      keys: (await listSigningKeys(ctx.tx, 'record')).map((k) => ({
        keyRef: k.key_ref,
        algorithm: 'Ed25519' as const,
        publicKey: k.public_key,
        fingerprintSha256: k.fingerprint_sha256,
        status: k.status,
        activatedAt: k.activated_at,
        retiredAt: k.retired_at,
        compromisedAt: k.compromised_at,
      })),
    }),
});
