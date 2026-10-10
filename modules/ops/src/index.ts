/**
 * @pantheons/ops: module 25. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/ops, never this package.
 */
import 'server-only';

export { manifest } from './manifest';
export * from './registry';
