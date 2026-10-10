import { afterAll, describe, expect, test } from 'vitest';
import { createDbHarness } from '@pantheons/testing/db';
import { SaveTemplateDraft } from '../../src/commands/save-template-draft';
import { SubmitTemplateVersion } from '../../src/commands/submit-template-version';
import { PublishTemplateVersion } from '../../src/commands/publish-template-version';
import { queries } from '../../src/registry';
import { makeStaff, makeTemplate } from './fixtures';

const { withRollback, closeDb } = createDbHarness({ name: 'comms', queries: [...queries] });
afterAll(closeDb);

const content = {
  subject: 'Your statement for {cycle_label} is ready',
  preheader: 'See your statement for {cycle_label}.',
  headline: 'Your statement is ready',
  bodySource: 'Your statement shows what you were paid and when. The amount is on your statement.',
  factsSpec: [{ label: 'Cycle', variable: 'cycle_label' }],
  ctaLabel: 'See your statement',
  ctaRoute: '/pay/statements/{statement_id}',
  declaredVariables: { cycle_label: 'text', statement_id: 'text' },
  copyGateKeys: [],
  isAiDrafted: false,
  changeNote: 'First draft.',
};

describe('template lifecycle (22 §3.1; two-person publish, COM-12)', () => {
  test('draft → submit → publish by a second person', async () => {
    await withRollback(async (h) => {
      const author = await makeStaff(h, ['content_designer']);
      const approver = await makeStaff(h, ['comms_editor']);
      const templateId = await makeTemplate(h);

      const draft = await h.command(SaveTemplateDraft, author, { templateId, content });
      expect(draft.ok).toBe(true);
      if (!draft.ok) return;
      expect(draft.value.lintStatus).not.toBe('errors');

      const submitted = await h.command(SubmitTemplateVersion, author, { templateVersionId: draft.value.versionId });
      expect(submitted.ok).toBe(true);

      // A clean draft may still carry style warnings; the approver notes why they are acceptable (A-30).
      const note = draft.value.lintStatus === 'warnings' ? 'Reviewed; the warnings are acceptable for this notice.' : null;
      const published = await h.command(PublishTemplateVersion, approver, { templateVersionId: draft.value.versionId, warningsNote: note });
      expect(published.ok, published.ok ? '' : JSON.stringify(published.error)).toBe(true);
      if (published.ok) expect(published.value.approverRole).toBe('comms_editor');

      const row = await h.sql<{ status: string; current: string | null }>('app_system', `
        select v.status, t.current_version_id as current from comms.template_versions v join comms.templates t on t.id = v.template_id where v.id = '${draft.value.versionId}'`);
      expect(row[0]?.status).toBe('published');
      expect(row[0]?.current).toBe(draft.value.versionId);
    });
  });

  test('the author cannot publish their own version (two-person)', async () => {
    await withRollback(async (h) => {
      const author = await makeStaff(h, ['comms_editor']);
      const templateId = await makeTemplate(h);
      const draft = await h.command(SaveTemplateDraft, author, { templateId, content });
      if (!draft.ok) throw new Error(draft.error.code);
      const sub = await h.command(SubmitTemplateVersion, author, { templateVersionId: draft.value.versionId });
      expect(sub.ok).toBe(true);
      const note = draft.value.lintStatus === 'warnings' ? 'Reviewed.' : null;
      const published = await h.command(PublishTemplateVersion, author, { templateVersionId: draft.value.versionId, warningsNote: note });
      expect(published.ok).toBe(false);
      if (!published.ok) expect(published.error.code).toBe('COMMS.APPROVER_INELIGIBLE');
    });
  });

  test('a draft with banned lexicon words cannot be submitted', async () => {
    await withRollback(async (h) => {
      const author = await makeStaff(h, ['content_designer']);
      const templateId = await makeTemplate(h);
      const bad = { ...content, bodySource: 'Our gig workers are freelancers; this is not employment.' };
      const draft = await h.command(SaveTemplateDraft, author, { templateId, content: bad });
      expect(draft.ok).toBe(true);
      if (!draft.ok) return;
      expect(draft.value.lintStatus).toBe('errors');
      const submit = await h.command(SubmitTemplateVersion, author, { templateVersionId: draft.value.versionId });
      expect(submit.ok).toBe(false);
      if (!submit.ok) expect(submit.error.code).toBe('COMMS.LINT_ERRORS');
    });
  });
});
