/**
 * Field schemas shared by the generated event payloads (00 §6 column naming, §7 data types).
 * The generator maps a payload field to one of these by its name; a name the rules do not cover
 * stays `z.unknown()` rather than guessing a type.
 */
import { anyTypedId, currencyCodeSchema } from '@pantheons/kernel';
import { z } from 'zod';

/**
 * `<entity>_id`: a typed ID with a registered prefix (00 §3.2) or, where a producer still sends the
 * database form, a UUID. Some payload IDs have no registered prefix yet (for example `attempt_id`
 * of `iam.auth_email.sent`), so the union keeps consumers from treating them as poison.
 */
export const entityId = z.union([anyTypedId, z.uuid()]).meta({ id: 'EntityId', description: 'Typed ID with a registered prefix (00 §3.2) or a UUID' });
export const entityIds = z.array(entityId);
/** A provider's own identifier (for example Resend's message ID). */
export const externalId = z.string().min(1);
/** `<verb>_at`: ISO 8601 instant (00 §7.2). */
export const instant = z.iso.datetime({ offset: true });
/** `<noun>_on`: civil date (00 §7.2). */
export const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** `is_…` / `has_…`. */
export const boolean = z.boolean();
/** `<name>_count`, `<name>_seconds`, `<name>_no`. */
export const nonNegativeInt = z.number().int().nonnegative();
/** `<name>_bps`: basis points (00 §6). */
export const bps = z.number().int();
/** `<name>_minor`: minor units as a decimal string in JSON (00 §7.1). */
export const minorUnits = z.string().regex(/^(0|[1-9][0-9]*)$/);
/** `<name>_sha256`: lowercase hex (00 §7.3). */
export const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
/** ISO 4217. */
export const currency = currencyCodeSchema;
/** Human reference code (00 §3.3). */
export const ref = z.string().min(1);
