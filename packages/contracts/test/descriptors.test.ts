import { describe, expect, test } from 'vitest';
import * as comms from '../src/comms/index';
import * as iam from '../src/iam/index';

describe('typed query descriptors (33 §2.4 step 1)', () => {
  test('every hand-written descriptor names a query the module document lists', () => {
    const iamDescriptors = [iam.GetActorContext, iam.GetSignInStatus, iam.GetGatedRouteContext, iam.GetMfaStatus, iam.ListSessions, iam.GetSessionExpiry, iam.ListStaffGrants];
    for (const d of iamDescriptors) expect(iam.queryNames).toContain(d.name);
    expect(comms.queryNames).toContain(comms.RenderAuthEmail.name);
  });

  test('RenderAuthEmail output carries a token-redacted body hash, never the code', () => {
    expect(Object.keys(comms.RenderAuthEmail.output.shape)).not.toContain('code');
    expect(comms.RenderAuthEmail.input.safeParse({ actionType: 'otp', code: '123456', link: 'https://app.pantheonsai.com/api/auth/confirm' }).success).toBe(true);
  });
});
