/**
 * True outside a production build, where a programming error should be loud rather than quiet.
 *
 * Bundlers replace `process.env.NODE_ENV` at build time (Next does, and so does
 * `preview/build.tsx`), so the development-only branch costs nothing in the shipped bundle.
 * Where there is no `process` at all this reads as production, which is the quiet branch: a
 * missing global must never be the reason a page throws in front of a visitor.
 */
export function isDevBuild(): boolean {
  return typeof process !== 'undefined' && process.env.NODE_ENV !== 'production';
}
