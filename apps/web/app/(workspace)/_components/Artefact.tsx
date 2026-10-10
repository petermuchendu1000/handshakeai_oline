/**
 * Brief content rendering shared by W-01 (the authoring shell) and W-05 (Referee review mode).
 *
 * Protected-category briefs (C14, W §0.3): the practitioner opted in, and the brief header already discloses that
 * they may step away at any time without penalty. The content of each artefact is therefore kept behind a
 * deliberate reveal rather than shown on open, so nobody meets distressing material before they are ready for it.
 *
 * Three decisions worth stating, because the obvious implementations get them wrong:
 *
 *   1. The reveal is PER ARTEFACT. A compare brief puts two or more artefacts on one page; a single page-wide
 *      toggle would expose all of them at once and defeat the point of letting someone steel themselves.
 *   2. It is a `<details>`, not a CSS blur. A blurred body is still in the accessibility tree, so the previous
 *      `filter: blur(8px)` protected sighted practitioners and read the material straight out to anyone using a
 *      screen reader. `<details>` hides it from everyone until they ask, and it works with JavaScript off.
 *   3. Revealing records NOTHING. Logging that a practitioner looked at content they were assigned and are being
 *      paid to work on would be monitoring of the person, not a safety control, and principle 3 (no worker
 *      spyware) rules it out. The Work log already counts focused time on the open brief; that is the only
 *      measurement this surface needs.
 */
import type { Artefact } from '@pantheons/work/client';
import { t } from '@/i18n/messages';

/** One artefact as readable text. Unknown kinds name themselves rather than rendering raw JSON at the practitioner. */
export function artefactText(a: Artefact): string {
  if (a.kind === 'prose' || a.kind === 'markdown' || a.kind === 'code') return a.text;
  if (a.kind === 'conversation') return a.turns.map((turn) => `${turn.role}: ${turn.text}`).join('\n\n');
  if (a.kind === 'step_structured') return a.steps.map((s) => s.text).join('\n\n');
  return `[${a.kind}]`;
}

export function ArtefactPane({
  artefact,
  label,
  protectedCategory = false,
}: {
  artefact: Artefact;
  label: string;
  protectedCategory?: boolean;
}) {
  const body = <div className="pa-ws-artefact__body">{artefactText(artefact)}</div>;
  return (
    <div className={`pa-ws-artefact ${protectedCategory ? 'pa-ws-artefact--protected' : ''}`}>
      <p className="pa-ws-artefact__label">{label}</p>
      {protectedCategory ? (
        <details className="pa-ws-protected">
          <summary className="pa-ws-protected__summary">{t('component.workspace.protected.reveal')}</summary>
          <p className="pa-ws-protected__note">{t('component.workspace.protected.note')}</p>
          {body}
        </details>
      ) : (
        body
      )}
    </div>
  );
}
