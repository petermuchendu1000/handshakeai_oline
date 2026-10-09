/**
 * Staff screens show a practitioner as a pseudonym plus internal id (blueprint Ops §0.8): never a name or email.
 * The pseudonym is derived from the id so it is stable and reveals nothing. Pure.
 */
export function practitionerPseudonym(practitionerId: string): string {
  const hex = practitionerId.replace(/-/g, '').toUpperCase();
  return `P-${hex.slice(-6)}`;
}
