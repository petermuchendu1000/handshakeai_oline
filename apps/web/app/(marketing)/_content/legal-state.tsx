/**
 * The live state of a legal document for the S-13–S-21 pages (23 §5.2 `GetLegalDocument`).
 *
 * The text itself is MDX in the repository (23 §4.1), so the page renders its own source; this component adds the
 * facts only the registry knows: which version is in force, from when, and whether a change is already published
 * and scheduled (the S-13/S-15 pending-change banner, §3.3). While no version is registered yet the strip renders
 * nothing at all, so a draft page never claims to be in force.
 */
import { Banner, formatDate } from '@pantheons/ui';
import { GetLegalDocument, type LegalDocumentKey } from '@pantheons/contracts/content';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { t } from './messages';

export type LegalState = {
  readonly versionLabel: string;
  readonly effectiveOn: string;
  readonly pending: { readonly effectiveOn: string; readonly changeSummary: string } | null;
} | null;

export async function loadLegalState(documentKey: LegalDocumentKey, actor?: ActorContext): Promise<LegalState> {
  const anon: ActorContext = actor ?? { kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' };
  // No registry to read means no version is in force, which is the state these pages are already written for: the
  // strip renders nothing and the document reads as the draft it is. `runQuery` throws while it is being called
  // rather than from the promise it returns, so the call has to sit inside the `try` for that to work at all.
  let answer;
  try {
    answer = await runQuery(GetLegalDocument, anon, { documentKey, versionLabel: null });
  } catch {
    return null;
  }
  if (!answer.ok || answer.value === null) return null;
  const doc = answer.value;
  return {
    versionLabel: doc.versionLabel,
    effectiveOn: doc.effectiveOn,
    pending: doc.pendingVersion === null ? null : { effectiveOn: doc.pendingVersion.effectiveOn, changeSummary: doc.pendingVersion.changeSummary },
  };
}

/** The version line and, when one is scheduled, the pending-change notice (C19: at least the published notice). */
export function LegalVersionStrip({
  state,
  versionLineKey,
  pendingKey,
  timeZone = 'UTC',
}: {
  state: LegalState;
  versionLineKey: 'S-17.cookies.versionLine' | 'S-18.subprocessors.versionLine';
  pendingKey?: 'S-18.subprocessors.pending';
  timeZone?: string;
}) {
  if (state === null) return null;
  return (
    <>
      <p className="mk-doc__note">
        {t(versionLineKey, { label: state.versionLabel, effective: formatDate(state.effectiveOn, { timeZone }) })}
      </p>
      {state.pending !== null && pendingKey !== undefined ? (
        <Banner
          tone="notice"
          title={t(pendingKey, { effective: formatDate(state.pending.effectiveOn, { timeZone }), summary: state.pending.changeSummary })}
          live="polite"
        />
      ) : null}
    </>
  );
}
