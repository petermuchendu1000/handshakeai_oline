/**
 * Leads (13 §2.2 `labs.leads`, §3.2, §4.1): the M-43 form fields, normalisation, the lead status machine and the
 * prefill a converted lead gives to the first scope (§4.1 item 6). Pure.
 */
import { z } from 'zod';
import { LEAD_NEEDS, LEAD_SECURITY_NEEDS, LEAD_TIMELINES, ORGANISATION_TYPES, type LeadStatus, type OrganisationType, type SectorLabel } from './enums';
import type { ScopeAnswers } from './scope';

export const leadFormSchema = z.object({
  workEmail: z.string().trim().min(3).max(320),
  fullName: z.string().trim().min(1).max(200),
  roleTitle: z.string().trim().max(200).nullable().default(null),
  organisationName: z.string().trim().min(1).max(200).nullable().default(null),
  organisationType: z.enum(ORGANISATION_TYPES),
  needs: z.array(z.enum(LEAD_NEEDS)).max(LEAD_NEEDS.length).default([]),
  fieldIds: z.array(z.uuid()).max(50).default([]),
  timeline: z.enum(LEAD_TIMELINES).nullable().default(null),
  securityNeed: z.enum(LEAD_SECURITY_NEEDS).nullable().default(null),
  notes: z.string().trim().max(5000).nullable().default(null),
  prefill: z.object({ service: z.string().max(60).optional(), type: z.string().max(60).optional(), segment: z.string().max(60).optional() }).default({}),
});
export type LeadForm = z.infer<typeof leadFormSchema>;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Lower-cased address and its domain, or null when the address is not plausible. */
export function normaliseWorkEmail(raw: string): { email: string; domain: string } | null {
  const email = raw.trim().toLowerCase();
  if (email.length < 3 || email.length > 320 || !EMAIL.test(email)) return null;
  const domain = email.slice(email.lastIndexOf('@') + 1);
  return { email, domain };
}

/** Organisation name when the form left it blank: the registrable part of the domain, as the lead's working name. */
export function organisationNameFromDomain(domain: string): string {
  const parts = domain.split('.').filter((p) => p.length > 0);
  const label = parts.length >= 2 ? parts[parts.length - 2] ?? domain : (parts[0] ?? domain);
  return label.slice(0, 200);
}

export const LEAD_TRANSITIONS: Readonly<Record<string, readonly LeadStatus[]>> = {
  contact: ['new'],
  qualify: ['contacted'],
  disqualify: ['new', 'contacted'],
  convert: ['contacted', 'qualified'],
};

export function leadAllows(action: keyof typeof LEAD_TRANSITIONS, status: LeadStatus): boolean {
  return (LEAD_TRANSITIONS[action] ?? []).includes(status);
}

/** Open leads still own the email address (`uq_leads__open_email`). */
export function isOpenLead(status: LeadStatus): boolean {
  return status === 'new' || status === 'contacted' || status === 'qualified';
}

/** Organisation type → the default sector label proposed for the tenant (13 §4.1 item 6). */
export function sectorFromOrganisationType(type: OrganisationType): SectorLabel {
  switch (type) {
    case 'frontier_lab':
      return 'frontier_lab';
    case 'ai_product_company':
      return 'ai_product_company';
    case 'research_institution':
      return 'research_institution';
    case 'enterprise_regulated':
    case 'other':
      return 'enterprise_other';
  }
}

/** Lead need → brief types (15's `work.brief_types` codes) offered as the scope's starting point. */
const NEED_BRIEF_TYPES: Readonly<Record<string, readonly string[]>> = {
  evaluations_rubrics: ['rubric_author', 'rubric_grade'],
  preference_sft: ['pairwise', 'ranked', 'reference_response'],
  environments_verifiers: ['code'],
  pilot: [],
  rubric_audit: ['rubric_grade'],
  not_sure: [],
};

/** The scope answers a converted lead prefills (organisation type → objective, needs → brief types, fields, security). */
export function scopePrefillFromLead(lead: {
  organisationType: OrganisationType;
  needs: readonly string[];
  fieldIds: readonly string[];
  securityNeed: string | null;
}): Partial<ScopeAnswers> {
  const briefTypes = [...new Set(lead.needs.flatMap((n) => NEED_BRIEF_TYPES[n] ?? []))];
  return {
    objective: { sectorDisclosure: sectorFromOrganisationType(lead.organisationType) },
    brief_types: briefTypes.length > 0 ? { briefTypeCodes: briefTypes } : {},
    fields_credentials: lead.fieldIds.length > 0 ? { fieldIds: [...lead.fieldIds] } : {},
    security_tier: lead.securityNeed === 'standard' ? { tier: 'standard' } : lead.securityNeed === 'client_environment' ? { tier: 'restricted' } : {},
  };
}
