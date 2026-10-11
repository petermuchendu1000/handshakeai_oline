/** comms.SetQuietHours (22 §4.9; E-48): owner only; times local to a valid IANA zone (null = the account's zone). */
import { defineCommand, fail, isValidTimeZone, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { readNumber } from '../infra/parameters';
import { quietHoursOf, upsertQuietHours } from '../infra/settings-repo';
import { isSignedIn } from './authorize';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const SetQuietHours = defineCommand({
  name: 'comms.SetQuietHours',
  // The zone stays `z.string()` deliberately, against ADR-0037's "a bare z.string() for a zone is a defect":
  // quiet hours IS a chosen site, but the handler below refuses a bad zone with the declared
  // COMMS.TIME_ZONE_INVALID, which a caller can render. `timeZoneSchema` here would answer a generic
  // validation failure instead and leave that declared error code dead. Do not "fix" this by swapping it.
  input: z.object({ isEnabled: z.boolean(), startLocal: hhmm, endLocal: hhmm, timeZone: z.string().nullable().default(null) }),
  output: z.object({ saved: z.literal(true) }),
  consequential: false,
  errors: [COMMS_ERRORS.timeZoneInvalid.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    if (input.timeZone !== null && !isValidTimeZone(input.timeZone)) return fail(COMMS_ERRORS.timeZoneInvalid);
    const existing = await quietHoursOf(ctx.tx, ctx.actor.userId as string);
    let cap = existing?.pushDailyCap;
    if (cap === undefined) {
      const p = await readNumber(ctx, 'comms.push_daily_cap');
      if (!p.ok) return p;
      cap = p.value;
    }
    const pushDailyCap = cap;
    return ctx.asWriter('comms', async (w) => {
      await upsertQuietHours(w, ctx.actor.userId as string, { ...input, pushDailyCap });
      return ok({ saved: true as const });
    });
  },
});
