import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, it } from 'vitest';
import plugin from '../src/index.js';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({
  languageOptions: { parser: tseslint.parser, ecmaVersion: 2022, sourceType: 'module' },
});
const rule = (name: string) => {
  const found = plugin.rules?.[name];
  if (!found) throw new Error(`rule ${name} missing`);
  return found;
};

describe('pantheons/no-clock-in-domain', () => {
  tester.run('no-clock-in-domain', rule('no-clock-in-domain'), {
    valid: [
      { code: 'const t = clock.now();', filename: '/r/modules/pay/src/domain/a.ts' },
      { code: "const d = new Date('2026-10-08T00:00:00Z');", filename: '/r/modules/pay/src/domain/a.ts' },
      { code: 'const t = Date.now();', filename: '/r/modules/pay/src/infra/a.ts' },
    ],
    invalid: [
      { code: 'const t = Date.now();', filename: '/r/modules/pay/src/domain/a.ts', errors: [{ messageId: 'dateNow' }] },
      { code: 'const d = new Date();', filename: '/r/modules/pay/src/domain/x/b.ts', errors: [{ messageId: 'newDate' }] },
      { code: 'const r = Math.random();', filename: '/r/modules/work/src/domain/c.ts', errors: [{ messageId: 'mathRandom' }] },
    ],
  });
});

describe('pantheons/no-console', () => {
  tester.run('no-console', rule('no-console'), {
    valid: [{ code: 'const console = { log() {} }; console.log(1);' }, { code: 'logger.info({ event: "x" });' }],
    invalid: [
      { code: 'console.log(1);', errors: [{ messageId: 'console' }] },
      { code: 'console.error(new Error("x"));', errors: [{ messageId: 'console' }] },
    ],
  });
});

describe('pantheons/no-set-role-outside-db', () => {
  tester.run('no-set-role-outside-db', rule('no-set-role-outside-db'), {
    valid: [
      { code: "const q = 'set local role authenticated';", filename: '/r/packages/db/src/with-actor.ts' },
      { code: "const q = 'select role from x';", filename: '/r/modules/iam/src/infra/q.ts' },
    ],
    invalid: [
      { code: "const q = 'SET LOCAL ROLE writer_pay';", filename: '/r/modules/pay/src/infra/q.ts', errors: [{ messageId: 'setRole' }] },
      { code: 'const q = sql`set role ${r}`;', filename: '/r/modules/pay/src/infra/q.ts', errors: [{ messageId: 'setRole' }] },
      { code: "const q = 'set   role app_system';", filename: '/r/apps/jobs/src/x.ts', errors: [{ messageId: 'setRole' }] },
    ],
  });
});

describe('pantheons/admin-client-fence', () => {
  tester.run('admin-client-fence', rule('admin-client-fence'), {
    valid: [
      { code: "import { createClient } from '@supabase/supabase-js'; const k = env.SUPABASE_AUTH_ADMIN_KEY; c.auth.admin.deleteUser(id);", filename: '/r/modules/iam/src/infra/auth-admin-port.ts' },
      { code: "const k = env['SUPABASE_STORAGE_ADMIN_KEY'];", filename: '/r/modules/platform/src/infra/storage-admin-port.ts' },
      { code: 'const a = auth.user;', filename: '/r/modules/iam/src/x.ts' },
    ],
    invalid: [
      { code: 'const k = env.SUPABASE_AUTH_ADMIN_KEY;', filename: '/r/modules/iam/src/x.ts', errors: [{ messageId: 'keyName' }] },
      { code: "const k = process.env['SUPABASE_SERVICE_ROLE_KEY'];", filename: '/r/apps/web/x.ts', errors: [{ messageId: 'keyName' }] },
      { code: "import { createClient } from '@supabase/supabase-js';", filename: '/r/packages/db/src/x.ts', errors: [{ messageId: 'constructor' }] },
      { code: 'client.auth.admin.signOut(id);', filename: '/r/modules/iam/src/x.ts', errors: [{ messageId: 'authAdmin' }] },
    ],
  });
});

describe('pantheons/no-public-env', () => {
  tester.run('no-public-env', rule('no-public-env'), {
    valid: [{ code: 'const a = process.env.RELEASE_SHA;' }, { code: 'const a = env.NEXT_PUBLIC_X;' }],
    invalid: [
      { code: 'const a = process.env.NEXT_PUBLIC_POSTHOG_KEY;', errors: [{ messageId: 'publicEnv' }] },
      { code: "const a = process.env['NEXT_PUBLIC_SENTRY_DSN'];", errors: [{ messageId: 'publicEnv' }] },
    ],
  });
});

describe('pantheons/record-no-pay', () => {
  tester.run('record-no-pay', rule('record-no-pay'), {
    valid: [
      // REC-3's P4 ladder exception: both sanctioned symbols, in the two forms 19 actually uses.
      { code: "import { PayRateMethodPublished } from '@pantheons/contracts/pay';", filename: '/r/modules/record/src/subscribers.ts' },
      { code: "export { GetPublicPaySheet as PayGetPublicPaySheet } from '@pantheons/contracts/pay';", filename: '/r/modules/record/src/infra/upstream.ts' },
      { code: "import { GetPublicPaySheet, PayRateMethodPublished } from '@pantheons/contracts/pay';", filename: '/r/modules/record/src/infra/upstream.ts' },
      { code: "import type { GetPublicPaySheet } from '@pantheons/contracts/pay';", filename: '/r/modules/record/src/infra/upstream.ts' },
      // Other modules may read pay freely; only 19 is fenced.
      { code: "import * as pay from '@pantheons/contracts/pay';", filename: '/r/modules/staffing/src/subscribers.ts' },
      { code: "import { GetLevel } from '@pantheons/contracts/record';", filename: '/r/modules/record/src/infra/upstream.ts' },
    ],
    invalid: [
      { code: "import { GetStatement } from '@pantheons/contracts/pay';", filename: '/r/modules/record/src/infra/upstream.ts', errors: [{ messageId: 'forbiddenSymbol' }] },
      {
        code: "import { GetPublicPaySheet, PayPayLineAccrued } from '@pantheons/contracts/pay';",
        filename: '/r/modules/record/src/subscribers.ts',
        errors: [
          {
            messageId: 'forbiddenSymbol',
            data: { name: 'PayPayLineAccrued', source: '@pantheons/contracts/pay', allowed: '`GetPublicPaySheet` and `PayRateMethodPublished`' },
          },
        ],
      },
      { code: "export { GetPayOwed } from '@pantheons/contracts/pay';", filename: '/r/modules/record/src/infra/upstream.ts', errors: [{ messageId: 'forbiddenSymbol' }] },
      // A namespace import or `export *` names no symbol, so it would otherwise walk straight through.
      { code: "import * as pay from '@pantheons/contracts/pay';", filename: '/r/modules/record/src/subscribers.ts', errors: [{ messageId: 'wildcardImport' }] },
      { code: "export * from '@pantheons/contracts/pay';", filename: '/r/modules/record/src/infra/upstream.ts', errors: [{ messageId: 'wildcardImport' }] },
    ],
  });
});

describe('pantheons/pay-independent-of-invoicing', () => {
  tester.run('pay-independent-of-invoicing', rule('pay-independent-of-invoicing'), {
    valid: [
      // What 17 really imports from 13 today (modules/pay/src/infra/upstream.ts).
      { code: "import { GetEngagementTerms } from '@pantheons/contracts/labs';", filename: '/r/modules/pay/src/infra/upstream.ts' },
      { code: "import { LabsEngagementOpened, LabsProjectPaused } from '@pantheons/contracts/labs';", filename: '/r/modules/pay/src/subscribers.ts' },
      { code: "const q = 'labs.GetEngagementTerms';", filename: '/r/modules/pay/src/infra/upstream.ts' },
      { code: "const e = 'labs.engagement.opened';", filename: '/r/modules/pay/src/subscribers.ts' },
      // 13 owns its own invoicing, and 20 may report on it; only 17 is fenced.
      { code: "import { GetInvoice, GetBillingSummary } from '@pantheons/contracts/labs'; const q = 'labs.ListInvoices';", filename: '/r/modules/ledger/src/queries/x.ts' },
    ],
    invalid: [
      { code: "import { GetBillingSummary } from '@pantheons/contracts/labs';", filename: '/r/modules/pay/src/queries/x.ts', errors: [{ messageId: 'invoiceSymbol', data: { name: 'GetBillingSummary' } }] },
      {
        code: "import { GetEngagementTerms, ListInvoices } from '@pantheons/contracts/labs';",
        filename: '/r/modules/pay/src/infra/upstream.ts',
        errors: [{ messageId: 'invoiceSymbol', data: { name: 'ListInvoices' } }],
      },
      { code: "import { LabsInvoicePaid } from '@pantheons/contracts/labs';", filename: '/r/modules/pay/src/subscribers.ts', errors: [{ messageId: 'invoiceSymbol' }] },
      { code: "export { GetInvoice as LabsGetInvoice } from '@pantheons/contracts/labs';", filename: '/r/modules/pay/src/infra/upstream.ts', errors: [{ messageId: 'invoiceSymbol' }] },
      // The registry resolves a query by name, so a call needs no import at all (13 L19 "calls no billing query").
      { code: "const r = await registry.query('labs.GetInvoice', { invoiceId });", filename: '/r/modules/pay/src/commands/prepare-pay-run.ts', errors: [{ messageId: 'invoiceQueryName' }] },
      { code: "const e = 'labs.invoice.overdue';", filename: '/r/modules/pay/src/subscribers.ts', errors: [{ messageId: 'invoiceEventType' }] },
      { code: 'const e = `labs.invoice.${verb}`;', filename: '/r/modules/pay/src/subscribers.ts', errors: [{ messageId: 'invoiceEventType' }] },
      { code: "const e = 'labs.billing_account.changed';", filename: '/r/modules/pay/src/subscribers.ts', errors: [{ messageId: 'invoiceEventType' }] },
      { code: "import * as labs from '@pantheons/contracts/labs';", filename: '/r/modules/pay/src/infra/upstream.ts', errors: [{ messageId: 'wildcardImport' }] },
    ],
  });
});

describe('pantheons/page-id-export', () => {
  tester.run('page-id-export', rule('page-id-export'), {
    valid: [
      { code: "export const pageId = 'E-41';\nexport default function Page() { return null; }", filename: '/r/apps/web/app/(app)/standing/page.tsx' },
      { code: "export const pageId = 'A-16' as const;", filename: '/r/apps/web/app/(ops)/pay/runs/[id]/page.tsx' },
      { code: 'export default function Layout() { return null; }', filename: '/r/apps/web/app/(app)/layout.tsx' },
    ],
    invalid: [
      { code: 'export default function Page() { return null; }', filename: '/r/apps/web/app/(app)/x/page.tsx', errors: [{ messageId: 'missing' }] },
      { code: "export const pageId = 'Z-99';", filename: '/r/apps/web/app/x/page.tsx', errors: [{ messageId: 'unknown' }] },
      { code: 'const id = "E-41"; export const pageId = id;', filename: '/r/apps/web/app/x/page.tsx', errors: [{ messageId: 'notLiteral' }] },
    ],
  });
});
