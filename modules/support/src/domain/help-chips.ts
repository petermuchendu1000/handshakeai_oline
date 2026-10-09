/**
 * "Popular for you" chip rules for E-52 (24 §4.1 item 1): each rule reads the owning module's query under the
 * practitioner and shows a chip linking to a help article. Rules are ordered by priority; at most `support.chip_max`.
 */
export interface ChipRule {
  readonly ruleKey: string;
  readonly labelKey: string;
  readonly articleRoute: string;
  readonly priority: number;
}

export const CHIP_RULES: readonly ChipRule[] = [
  { ruleKey: 'open_account_review', labelKey: 'help.chip.account_review', articleRoute: '/help/articles/how-account-reviews-work', priority: 10 },
  { ruleKey: 'pay_date_soon', labelKey: 'help.chip.pay_date', articleRoute: '/help/articles/when-will-i-be-paid', priority: 20 },
  { ruleKey: 'open_pay_query', labelKey: 'help.chip.pay_query', articleRoute: '/help/articles/how-pay-queries-work', priority: 30 },
  { ruleKey: 'open_offer', labelKey: 'help.chip.offer', articleRoute: '/help/articles/questions-about-an-offer', priority: 40 },
  { ruleKey: 'application_undecided', labelKey: 'help.chip.application', articleRoute: '/help/articles/what-happens-after-i-apply', priority: 50 },
];

export function pickChips(matched: ReadonlySet<string>, max: number): ChipRule[] {
  return CHIP_RULES.filter((r) => matched.has(r.ruleKey)).sort((a, b) => a.priority - b.priority).slice(0, Math.max(0, max));
}

/** Help categories on E-52 (labels are i18n keys; articles come from 23). */
export const HELP_CATEGORIES: readonly { key: string; labelKey: string }[] = [
  { key: 'getting_started', labelKey: 'help.category.getting_started' },
  { key: 'pay', labelKey: 'help.category.pay' },
  { key: 'standing', labelKey: 'help.category.standing' },
  { key: 'briefs', labelKey: 'help.category.briefs' },
  { key: 'qualifications', labelKey: 'help.category.qualifications' },
  { key: 'account', labelKey: 'help.category.account' },
  { key: 'privacy', labelKey: 'help.category.privacy' },
];
