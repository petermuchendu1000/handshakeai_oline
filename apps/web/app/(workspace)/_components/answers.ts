/**
 * Readable rendering of a saved answer, for the surfaces that display an answer rather than collect it (W-05
 * Referee review mode, W-06 submission confirmation).
 *
 * The shapes are exactly `answerSchemaFor` in `@pantheons/work/client`, so this is the read-side twin of
 * `QuestionControl`. Before this, W-05 showed the Referee `JSON.stringify(answer)`: a Referee deciding whether a
 * practitioner's work meets the Standard was reading `{"scores":{"c1":{"value":3,…` — the reasoning a challenge
 * would later turn on (C10) rendered as a machine artefact.
 *
 * Anything this does not recognise falls back to the JSON, which is honest: better an ugly value than a confident
 * mis-rendering of someone's verdict.
 */
import type { Question } from '@pantheons/work/client';

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const labelFor = (keys: readonly { key: string; label?: string }[], key: string): string => keys.find((k) => k.key === key)?.label ?? key;

export function formatAnswer(question: Question, value: unknown): string {
  if (value === undefined || value === null) return '—';
  const v = asRecord(value);

  switch (question.kind) {
    case 'preference_choice':
      return String(v['choice'] ?? '—');
    case 'preference_strength':
      return v['value'] === undefined ? '—' : `${String(v['value'])} of ${question.points} (${question.left_label} … ${question.right_label})`;
    case 'confidence':
      return String(v['value'] ?? '—');
    case 'free_text':
      return String(v['text'] ?? '—');
    case 'markdown_response': {
      const refs = Array.isArray(v['references']) ? (v['references'] as { title?: string }[]) : [];
      const body = String(v['response_md'] ?? '—');
      return refs.length === 0 ? body : `${body}\n\nReferences: ${refs.map((r) => r.title ?? '').filter(Boolean).join('; ')}`;
    }
    case 'code_response': {
      const run = asRecord(v['last_run']);
      const tests = Array.isArray(v['custom_tests']) ? v['custom_tests'].length : 0;
      const header = `${String(v['language'] ?? '')}${tests > 0 ? ` · ${tests} test(s)` : ''}${
        run['passed'] === undefined ? '' : ` · ${String(run['passed'])} passed, ${String(run['failed'])} failed, ${String(run['errored'])} errored`
      }`;
      return `${header}\n\n${String(v['source'] ?? '')}`;
    }
    case 'rank_order': {
      const order = Array.isArray(v['order']) ? (v['order'] as string[][]) : [];
      return order.length === 0 ? '—' : order.map((tier, i) => `${i + 1}. ${tier.join(' = ')}`).join('\n');
    }
    case 'dimension_ratings': {
      const ratings = asRecord(v['ratings']);
      const rows = question.dimensions.map((d) => `${d.label ?? d.key}: ${ratings[d.key] === undefined ? '—' : String(ratings[d.key])}`);
      return rows.length === 0 ? '—' : rows.join('\n');
    }
    case 'criteria_scores': {
      const scores = asRecord(v['scores']);
      const rows = question.criteria.map((c) => {
        const s = asRecord(scores[c.key]);
        if (s['na'] === true) return `${labelFor(question.criteria, c.key)}: not applicable${s['na_reason'] ? ` (${String(s['na_reason'])})` : ''}`;
        return `${labelFor(question.criteria, c.key)}: ${s['value'] === undefined || s['value'] === null ? '—' : String(s['value'])}`;
      });
      return rows.length === 0 ? '—' : rows.join('\n');
    }
    case 'overall_pass':
      return v['value'] === undefined ? '—' : `${v['value'] === true ? 'Pass' : 'Does not pass'}${v['override_reason'] ? ` — ${String(v['override_reason'])}` : ''}`;
    case 'flags': {
      const selected = Array.isArray(v['selected']) ? (v['selected'] as string[]) : [];
      return selected.length === 0 ? 'None' : selected.map((k) => labelFor(question.flags, k)).join(', ');
    }
    case 'step_ratings': {
      const steps = asRecord(v['steps']);
      const rows = Object.entries(steps).map(([k, s]) => `${k}: ${String(asRecord(s)['rating'] ?? '—')}`);
      return rows.length === 0 ? '—' : rows.join('\n');
    }
    case 'criteria_builder': {
      const criteria = Array.isArray(v['criteria']) ? (v['criteria'] as Record<string, unknown>[]) : [];
      return criteria.length === 0
        ? '—'
        : criteria
            .map((c, i) => `${i + 1}. ${String(c['statement'] ?? '')} (${String(c['type'] ?? '')}, weight ${String(c['weight'] ?? '')}${c['must_pass'] === true ? ', must pass' : ''})`)
            .join('\n');
    }
    case 'attestation':
      return v['attested'] === true ? 'Attested' : '—';
    default:
      return JSON.stringify(value);
  }
}
