/**
 * @pantheons/delivery: module 21. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/delivery, never this package.
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
export { DELIVERY_ERRORS } from './domain/errors';
