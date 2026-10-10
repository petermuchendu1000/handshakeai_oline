/**
 * @pantheons/quality: module 16. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/quality, never this package.
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export { QUALITY_ERRORS } from './domain/errors';
