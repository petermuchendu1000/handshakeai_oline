/**
 * Default English strings for shared components, keyed `component.<name>.<key>` (00 §13).
 * Apps pass their catalogue values through each component's `labels` prop; these defaults
 * exist so a component never renders an empty label. Brand terms are glossary-locked.
 */
export const defaultMessages = {
  'component.ledgerFigure.asOf': 'as of {date}',
  'component.ledgerFigure.n': 'n = {n}',
  'component.ledgerFigure.definition': 'Definition',
  'component.ledgerFigure.source': 'How this is measured',
  'component.ledgerFigure.preLive': 'Publishing {quarter}',
  'component.ledgerFigure.preLiveNoQuarter': 'Not yet published',
  'component.ledgerFigure.suppressed': 'Fewer than {k} cases, so this figure is not shown',
  'component.ledgerFigure.suppressedNoK': 'Too few cases to show this figure',
  'component.ledgerFigure.notApplicable': 'Does not apply to this period',
  'component.ledgerFigure.stale': 'Older than one quarter',
  'component.ledgerFigure.restated': 'Restated',
  'component.ledgerFigure.retired': 'Retired metric',
  'component.ledgerFigure.unavailable': 'Figure unavailable. See the last published Ledger',
  'component.ledgerFigure.forecast': 'Forecast',
  'component.ledgerFigure.ci': '95% CI {low}–{high}',
  'component.ledgerFigure.loading': 'Loading figure',
  'component.ledgerFigure.inspect': 'Inspect',
  'component.gate.prelive': 'Pre-live',
  'component.gate.live': 'Live',
  'component.standing.good_standing': 'Good Standing',
  'component.standing.notice': 'Notice period running',
  'component.standing.review': 'Account review open',
  'component.standing.restricted': 'Some access restricted',
  'component.payLine.query': 'Query this line',
  'component.pagination.label': 'Pagination',
  'component.pagination.previous': 'Previous',
  'component.pagination.next': 'Next',
  'component.pagination.page': 'Page {page}',
  'component.breadcrumbs.label': 'Breadcrumb',
  'component.dialog.close': 'Close',
  'component.toast.dismiss': 'Dismiss',
  'component.toast.region': 'Notifications',
  'component.field.required': 'Required',
  'component.field.optional': 'Optional',
  'component.field.error': 'Error:',
  'component.skeleton.loading': 'Loading',
  'component.shell.skip': 'Skip to content',
  'component.shell.menu': 'Menu',
  'component.footer.sections': 'Site sections',
  'component.workLog.label': 'Work log',
  'component.workLog.estimate': 'est. {min}–{max} min',
  'component.workLog.over': 'Over estimate: still paid',
  'component.workLog.paused': 'Paused',
  'component.stepper.required': 'Required',
  'component.stepper.optional': 'Optional',
  'component.stepper.status.not_started': 'Not started',
  'component.stepper.status.in_progress': 'In progress',
  'component.stepper.status.done': 'Done',
  'component.stepper.status.locked': 'Locked',
  'component.stepper.status.attention': 'Needs attention',
  'component.errorState.reference': 'Reference',
  'component.environment.local': 'Local environment · synthetic data',
  'component.environment.preview': 'Preview of PR #{pr} · synthetic data',
  'component.environment.previewNoPr': 'Preview · synthetic data',
  'component.environment.staging': 'Staging · synthetic data',
} as const;

export type MessageKey = keyof typeof defaultMessages;

/** Minimal `{name}` interpolation for the defaults above (ICU formatting lives in the app). */
export function format(
  template: string,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}

export function msg(key: MessageKey, values?: Readonly<Record<string, string | number>>): string {
  return format(defaultMessages[key], values);
}
