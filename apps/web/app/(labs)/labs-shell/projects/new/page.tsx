import type { Metadata } from 'next';
import { Button, Card, Field, Input, PageHeader, Textarea } from '@pantheons/ui';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { requireLabActor } from '../../_labs/server';
import { createProjectScopeAction } from '../../_labs/actions';
import { t } from '../../_labs/messages';
import { Outcome, type Search } from '../../_labs/parts';

/**
 * L-02 (start) New project, `/projects/new`. Names the project and opens the six-step scope, then redirects to
 * the wizard at `/projects/:id/scope`. One plain form, so it works with JavaScript off.
 */
export const pageId = 'L-02';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-02.new.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { actor } = await requireLabActor('/projects/new');
  const title = t('L-02.new.title');

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader title={title} lede={t('L-02.new.deck')} breadcrumbs={[{ label: t('L-01.header.title'), href: '/' }, { label: title }]} />
      <Outcome sp={sp} />

      <Card title={t('L-02.new.cardTitle')} headingLevel={2}>
        <form action={createProjectScopeAction} className="pa-labs-form">
          <Field label={t('L-02.new.name')} hint={t('L-02.new.nameHint')} required>
            <Input name="projectName" required maxLength={200} autoComplete="off" />
          </Field>
          <Field label={t('L-02.new.objective')} hint={t('L-02.new.objectiveHint')} showOptional>
            <Textarea name="objective" rows={4} maxLength={4000} />
          </Field>
          <input type="hidden" name="timeZone" value={actor.timeZone ?? 'UTC'} />
          <div className="pa-labs-actions">
            <Button type="submit" variant="primary">
              {t('L-02.new.submit')}
            </Button>
            <Button href="/" variant="tertiary">
              {t('component.cancel')}
            </Button>
          </div>
        </form>
        <p className="pa-labs-meta">{t('L-02.new.note')}</p>
      </Card>
    </LabSurfaceShell>
  );
}
