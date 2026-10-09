/**
 * Work's feature flags (15 §10.3; ADR-0029). Stored in `platform.feature_flags`; these are the declared defaults
 * the flags client falls back to when a flag has no row.
 */
import { defineFlags } from '@pantheons/kernel';

export const flags = defineFlags({
  'work.paste_event_logging': {
    kind: 'ops',
    owner: 'work',
    default: false,
    description: 'Record the size (never the content) of large pastes as process evidence (W-04). Off until D-06 is decided.',
    pages: ['W-04', 'M-11', 'E-49'],
  },
  'work.outage_auto_credit': {
    kind: 'kill_switch',
    owner: 'work',
    default: true,
    safeState: false,
    description: 'Credit Work log time lost to our own outages automatically, with a system Decision Record (D-35).',
    pages: ['S-09', 'S-10', 'S-12'],
  },
  'work.code_critic': {
    kind: 'ops',
    owner: 'work',
    default: false,
    description: 'Optional automated checker on code briefs: points, never writes (W-04, D-83). Off per practitioner by default.',
    pages: ['W-04'],
  },
  'work.code_runner': {
    kind: 'ops',
    owner: 'work',
    default: false,
    description: 'In-browser sandboxed code runner for code briefs (W-04, v1, D-83).',
    pages: ['W-04'],
  },
});
