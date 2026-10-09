/**
 * Project phase machine (13 §3.4), pause overlay (§3.5) and lab-org status machine (§3.1). Mirrored by the trigger
 * `projects__phase_transition_guard` (L13). Pure.
 */
import type { OrgStatus, ProjectPhase } from './enums';

/** Allowed (from, to) phase transitions, exactly the trigger's list. */
export const PHASE_TRANSITIONS: readonly (readonly [ProjectPhase, ProjectPhase])[] = [
  ['scoping', 'contracting'],
  ['contracting', 'panel_forming'],
  ['panel_forming', 'pilot'],
  ['panel_forming', 'production'],
  ['pilot', 'production'],
  ['pilot', 'winding_down'],
  ['production', 'winding_down'],
  ['panel_forming', 'winding_down'],
  ['winding_down', 'complete'],
];

export function isPhaseTransitionAllowed(from: ProjectPhase, to: ProjectPhase): boolean {
  return PHASE_TRANSITIONS.some(([f, t]) => f === from && t === to);
}

/** Transitions a delivery lead drives through AdvanceProjectPhase (the rest happen inside SendSow, SignSow or events). */
export const COMMAND_PHASE_TARGETS: readonly ProjectPhase[] = ['pilot', 'production', 'winding_down', 'complete'];

/** Transitions into these phases are consequential (ENG-END DR, 13 §4.4 item 3). */
export function phaseNeedsDecision(to: ProjectPhase): boolean {
  return to === 'winding_down' || to === 'complete';
}

export function reasonActionForPhase(to: ProjectPhase): 'ENG-END/project_wind_down' | 'ENG-END/project_complete' | null {
  if (to === 'winding_down') return 'ENG-END/project_wind_down';
  if (to === 'complete') return 'ENG-END/project_complete';
  return null;
}

export const PAUSABLE_PHASES: readonly ProjectPhase[] = ['panel_forming', 'pilot', 'production'];
export const OPENABLE_PHASES: readonly ProjectPhase[] = ['panel_forming', 'pilot', 'production'];
export const ARCHIVABLE_PHASES: readonly ProjectPhase[] = ['scoping', 'contracting'];

export function canPause(phase: ProjectPhase, isPaused: boolean): 'ok' | 'already_paused' | 'phase' {
  if (isPaused) return 'already_paused';
  return PAUSABLE_PHASES.includes(phase) ? 'ok' : 'phase';
}

/** Facts the guard of each command-driven transition reads (13 §3.4 table). */
export interface PhaseGuardFacts {
  readonly isPaused: boolean;
  readonly standardHasLiveVersion: boolean;
  readonly workflowActive: boolean;
  readonly panelSpecConfirmed: boolean;
  /** The signed SOW waives the pilot (pilot price null and acceptance criteria say "no pilot"). */
  readonly sowWaivesPilot: boolean;
  /** For `complete`: from 14, 21 and the billing records. */
  readonly placementsNotEnded: number | null;
  readonly unsettledBatches: number | null;
  readonly finalInvoiceIssued: boolean;
}

export type PhaseGuardItem =
  | 'project_paused'
  | 'standard_not_live'
  | 'workflow_not_active'
  | 'panel_spec_not_confirmed'
  | 'sow_requires_pilot'
  | 'placements_not_ended'
  | 'placements_unknown'
  | 'deliveries_unsettled'
  | 'deliveries_unknown'
  | 'final_invoice_missing';

/** Outstanding items that block the transition (empty = allowed). The error lists them (Ops §0.7 checklist pattern). */
export function phaseGuardOutstanding(from: ProjectPhase, to: ProjectPhase, f: PhaseGuardFacts): PhaseGuardItem[] {
  const out: PhaseGuardItem[] = [];
  if (from === 'panel_forming' && (to === 'pilot' || to === 'production')) {
    if (f.isPaused) out.push('project_paused');
    if (!f.standardHasLiveVersion) out.push('standard_not_live');
    if (!f.workflowActive) out.push('workflow_not_active');
    if (!f.panelSpecConfirmed) out.push('panel_spec_not_confirmed');
    if (to === 'production' && !f.sowWaivesPilot) out.push('sow_requires_pilot');
  }
  if (to === 'complete') {
    if (f.placementsNotEnded === null) out.push('placements_unknown');
    else if (f.placementsNotEnded > 0) out.push('placements_not_ended');
    if (f.unsettledBatches === null) out.push('deliveries_unknown');
    else if (f.unsettledBatches > 0) out.push('deliveries_unsettled');
    if (!f.finalInvoiceIssued) out.push('final_invoice_missing');
  }
  return out;
}

/** Lab-org status machine (13 §3.1). */
export const ORG_TRANSITIONS: readonly (readonly [OrgStatus, OrgStatus])[] = [
  ['onboarding', 'active'],
  ['active', 'suspended'],
  ['suspended', 'active'],
  ['active', 'closed'],
  ['onboarding', 'closed'],
];

export function isOrgTransitionAllowed(from: OrgStatus, to: OrgStatus): boolean {
  return ORG_TRANSITIONS.some(([f, t]) => f === from && t === to);
}

/** New projects may be created only for a tenant that is not suspended or closed (LABS.ORG_NOT_ACTIVE). */
export function orgAcceptsProjects(status: OrgStatus): boolean {
  return status === 'onboarding' || status === 'active';
}

/** Staff-facing project code names (A-06 mask): a word list and a numeric suffix; uniqueness is the database's. */
export const CODE_NAME_WORDS = [
  'Kestrel', 'Heron', 'Osprey', 'Plover', 'Curlew', 'Merlin', 'Avocet', 'Lapwing', 'Dunlin', 'Shrike',
  'Wren', 'Linnet', 'Ibis', 'Egret', 'Petrel', 'Tern', 'Sparrow', 'Swift', 'Martin', 'Kite',
] as const;

/** Picks a code name from two random numbers in [0, 1) (randomness is injected). */
export function codeNameFrom(r1: number, r2: number): string {
  const word = CODE_NAME_WORDS[Math.floor(r1 * CODE_NAME_WORDS.length) % CODE_NAME_WORDS.length] ?? 'Kestrel';
  const n = 100 + Math.floor(r2 * 900);
  return `${word}-${n}`;
}
