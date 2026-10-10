import { describe, expect, test } from 'vitest';
import { eventNamesInCell, splitRow, splitTopLevel, stripParens, tables } from '../src/docs';
import { decisionInfo, operationNames } from '../src/generate/module-doc';
import { orderingKeyOf, parsePayloadCell } from '../src/generate/registry';
import { eventConstName, fieldExpression } from '../src/generate/contracts';

describe('markdown helpers', () => {
  test('rows split on unescaped pipes outside code', () => {
    expect(splitRow('| a | `x | y` | b \\| c |')).toEqual(['a', '`x | y`', 'b | c']);
    expect(tables(['| A | B |', '|---|---|', '| 1 | 2 |', '', 'text'])).toEqual([{ header: ['A', 'B'], rows: [['1', '2']] }]);
    expect(splitTopLevel('a, b (c, d), {e, f}', ',')).toEqual(['a', 'b (c, d)', '{e, f}']);
    expect(stripParens('x (y (z)) w')).toBe('x  w');
  });

  test('event shorthand expands', () => {
    expect(eventNamesInCell('`staffing.offer.accepted` / `declined` / `expired`')).toEqual(['staffing.offer.accepted', 'staffing.offer.declined', 'staffing.offer.expired']);
    expect(eventNamesInCell('`profile.credential.added` / `.updated`')).toEqual(['profile.credential.added', 'profile.credential.updated']);
    expect(eventNamesInCell('`comms.message.failed` (priority `p1_rights`)')).toEqual(['comms.message.failed']);
  });
});

describe('payload parsing', () => {
  test('fields, optional, nullable, enums, nested and arrays', () => {
    const p = parsePayloadCell('`user_id` (null for new addresses), `reason` (`user`, `recovery_code`), `origin? {module, ref}`, `links[] {kind, id}`, `account_review_id` or `appeal_id`, totals per currency');
    expect(p.fields.map((f) => [f.name, f.optional, f.nullable, f.array, f.enumValues?.length ?? 0, f.nested?.length ?? 0])).toEqual([
      ['user_id', false, true, false, 0, 0],
      ['reason', false, false, false, 2, 0],
      ['origin', true, false, false, 0, 2],
      ['links', false, false, true, 0, 2],
      ['account_review_id', true, false, false, 0, 0],
      ['appeal_id', true, false, false, 0, 0],
    ]);
    expect(p.prose).toEqual(['totals per currency']);
  });

  test('field types follow the 00 §6 naming rules and nothing else', () => {
    const t = (name: string): string => fieldExpression({ name, optional: false, nullable: false, array: false, enumValues: null, nested: null });
    expect(t('statement_id')).toBe('f.entityId');
    expect(t('item_ids')).toBe('f.entityIds');
    expect(t('paid_at')).toBe('f.instant');
    expect(t('scheduled_pay_on')).toBe('f.civilDate');
    expect(t('is_rework')).toBe('f.boolean');
    expect(t('focused_seconds')).toBe('f.nonNegativeInt');
    expect(t('sample_rate_bps')).toBe('f.bps');
    expect(t('provider_message_id')).toBe('f.externalId');
    expect(t('amount')).toBe('z.unknown()');
    // A name ending in `_id` that is not an entity id: typing it as one made every copy-gate change fail
    // EVENT_PAYLOAD_INVALID, and a hand fix in the generated file would be stomped by the next run.
    expect(t('commitment_id')).toBe('z.string().regex(/^C([1-9]|1[0-9]|2[0-2])$/)');
    expect(t('commitment_ids')).toBe('z.array(z.string().regex(/^C([1-9]|1[0-9]|2[0-2])$/))');
    expect(eventConstName('pay.statement.published')).toBe('PayStatementPublished');
  });
});

describe('Decision Record detection', () => {
  test('DR with a family in the documents’ notations', () => {
    expect(decisionInfo('`hold` created; DR [`PAY-HOLD`]; event')).toEqual({ consequential: true, reasonFamily: 'PAY-HOLD' });
    expect(decisionInfo('DR `ACCESS/grant` + `iam.staff_access.granted`')).toEqual({ consequential: true, reasonFamily: 'ACCESS' });
    expect(decisionInfo('DR 2p; `pay.hold.created` | `PAY.SECOND_APPROVER_REQUIRED`, `CONFLICT`')).toEqual({ consequential: true, reasonFamily: null });
    expect(decisionInfo('No DR: routing decides nothing about the person')).toEqual({ consequential: false, reasonFamily: null });
    expect(decisionInfo('verifies the DR chain for the day')).toEqual({ consequential: false, reasonFamily: null });
  });
});

describe('operation names and ordering keys', () => {
  test('struck-through operations are history, not commands', () => {
    expect(operationNames('~~`record.RotateSigningKey`~~', 'record')).toEqual([]);
    expect(operationNames('`ApproveHold` / ~~`OldHold`~~ / `RejectHold`', 'pay')).toEqual(['pay.ApproveHold', 'pay.RejectHold']);
  });

  test('the ordering key is the first key named, or the natural key of uuid_v5', () => {
    expect(orderingKeyOf('`pay_run` · pay_run_id')).toBe('pay_run_id');
    expect(orderingKeyOf('`ops_case` · project_id (run_id when unscoped)')).toBe('project_id');
    expect(orderingKeyOf("`signing_key` · `app.uuid_v5('platform.signing_key', key_ref)`")).toBe('key_ref');
    expect(orderingKeyOf('`entry`')).toBeNull();
  });
});
