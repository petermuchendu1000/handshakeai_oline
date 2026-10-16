/** Module 13's query implementations, registered by the composition root (33 §2.4 step 3). */
import type { QueryDefinition } from '@pantheons/kernel';
import { getOrgHome } from './get-org-home';
import { getProjectScope, getScopeImpact } from './scope';
import { getProject } from './project';
import { getSow, getSowDiff } from './sow';
import { getPinnedStandard, getStandardChangeImpact, getStandardDiff, getStandardVersionQuery, listStandardVersions } from './standards';
import { getTrainingModuleQuery, getWorkflowQuery } from './training-workflow';
import { getEngagementListing, getEngagementTerms, getPublicEngagementFacts, listEngagementListings, listEngagementNotices } from './engagements';
import { getControlRoom, getLeadQuery, listDemandSchedule, listLeadsQuery, listProjects } from './staff';
import { getBillingSummary, getInvoiceQuery, listInvoicesQuery } from './billing';
import { exportPractitionerData, getLabOrgSetup } from './system';

export const queries: readonly QueryDefinition[] = [
  getOrgHome, getProjectScope, getScopeImpact, getProject, getSow, getSowDiff,
  listStandardVersions, getStandardVersionQuery, getStandardDiff, getPinnedStandard, getStandardChangeImpact,
  getTrainingModuleQuery, getWorkflowQuery,
  getEngagementTerms, listEngagementListings, getEngagementListing, getPublicEngagementFacts, listEngagementNotices,
  listProjects, listLeadsQuery, getLeadQuery, getControlRoom, listDemandSchedule,
  listInvoicesQuery, getInvoiceQuery, getBillingSummary,
  getLabOrgSetup, exportPractitionerData,
] as unknown as readonly QueryDefinition[];
