import { describe, expect, test } from 'vitest';
import { HTTP_STATUS, appError, fail, isErrorCode, isReportable, kernelError, ok, toProblemDetails } from '../src/index';

describe('Result and AppError (00 §11)', () => {
  test('error codes are <MODULE>.<REASON> with a module prefix', () => {
    expect(isErrorCode('PAY.HOLD_REQUIRES_CASE')).toBe(true);
    expect(isErrorCode('STAFFING.WIND_DOWN_UNAVAILABLE')).toBe(true);
    expect(isErrorCode('KERNEL.X')).toBe(false);
    expect(isErrorCode('pay.hold')).toBe(false);
    expect(() => appError({ code: 'NOPE.X' as never, category: 'internal' })).toThrow();
  });

  test('appError fills the message key and a fresh ERR reference', () => {
    const e = appError({ code: 'PAY.HOLD_REQUIRES_CASE', category: 'precondition' });
    expect(e.messageKey).toBe('errors.PAY.HOLD_REQUIRES_CASE');
    expect(e.refCode).toMatch(/^ERR-[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(appError({ code: 'PAY.X', category: 'internal' }).refCode).not.toBe(e.refCode);
  });

  test('kernel errors live in the module namespace', () => {
    expect(kernelError('pay', 'conflict').code).toBe('PAY.CONFLICT');
    expect(kernelError('staffing', 'invalidTransition').category).toBe('conflict');
    expect(kernelError('iam', 'inputInvalid').category).toBe('validation');
  });

  test('HTTP mapping and Sentry reporting follow 00 §11 and 33 §8.4', () => {
    expect(HTTP_STATUS.precondition).toBe(412);
    expect(HTTP_STATUS.validation).toBe(422);
    expect(isReportable(kernelError('pay', 'internal'))).toBe(true);
    expect(isReportable(kernelError('pay', 'conflict'))).toBe(false);
    const problem = toProblemDetails(kernelError('pay', 'notFound'));
    expect(problem.status).toBe(404);
    expect(problem.ref_code).toMatch(/^ERR-/);
  });

  test('ok and fail build the two Result variants', () => {
    expect(ok(3)).toEqual({ ok: true, value: 3 });
    const failed = fail({ code: 'PAY.X', category: 'conflict' });
    expect(failed.ok).toBe(false);
  });
});
