/**
 * Queries 20 consumes (20 §8.1): labs project facts and ops commitment status/parameters. 20 is pull-based over
 * reporting views for metrics; these few operational reads are the only cross-module queries it makes.
 */
export { GetProject as LabsGetProject, GetEngagementTerms as LabsGetEngagementTerms } from '@pantheons/contracts/labs';
export { GetCommitmentStatus as OpsGetCommitmentStatus, GetCommitmentParameter as OpsGetCommitmentParameter } from '@pantheons/contracts/ops';
