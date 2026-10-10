/**
 * The lab invitation email (10 §3.5, §4.4; L-21, S-05). Pure: the link is built by the caller and passed in.
 *
 * **Why 10 sends this one and 22 does not.** 22 owns every other message, and 22 renders the
 * `iam.lab_invitation` notice. But the accept link carries a one-time secret, and I-10-13 says that secret
 * exists in plain form exactly once, in the result of the call that made it. Handing it to 22 would mean
 * putting it either in the event payload — which the outbox stores and can replay — or in a query 22 can
 * call back on, which means storing it in clear. Both break the invariant. So the token stays inside 10 and
 * 10 sends the link, the same way it already sends sign-in links (10 §8, the one existing carve-out).
 * [decided in build: reported to 22 and 26 with the alternative spec, should they prefer to route it.]
 *
 * Nothing in this copy is a claim we have not kept: no statistics, no names of other people, no promise
 * about what the organisation will do. It says who invited them, to what, and when the link stops working.
 */

export interface InvitationEmailInput {
  /** The organisation's own name as 13 holds it, or null when 13 has not named it. */
  readonly orgName: string | null;
  readonly roleName: string;
  readonly acceptUrl: string;
  /** Civil date the link stops working, already formatted for the reader. */
  readonly expiresOn: string;
  readonly kind: 'member' | 'guest';
  readonly resend: boolean;
}

export interface RenderedInvitationEmail {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderInvitationEmail(input: InvitationEmailInput): RenderedInvitationEmail {
  // An organisation 13 has not named is described, never guessed at.
  const org = input.orgName ?? 'your organisation';
  const subject = input.resend ? `Your new link to join ${org}` : `You have been invited to join ${org}`;
  const opening = input.resend
    ? `Here is a new link to join ${org} on Pantheons AI. The previous link has stopped working.`
    : `You have been invited to join ${org} on Pantheons AI as ${input.roleName}.`;
  const guestLine =
    input.kind === 'guest'
      ? 'This is guest access, so it ends on a date the organisation set. You will see the date once you are in.'
      : null;
  const lines = [
    opening,
    `Open this link to accept: ${input.acceptUrl}`,
    `The link works once and stops working on ${input.expiresOn}. If it has expired, ask an admin in ${org} to send another.`,
    'You have to sign in with the address this was sent to. A forwarded link will not let someone else in.',
    ...(guestLine === null ? [] : [guestLine]),
    'If you were not expecting this, you can ignore it and nothing happens.',
  ];
  return {
    subject,
    text: lines.join('\n\n'),
    html: lines
      .map((line) =>
        line.startsWith('Open this link to accept: ')
          ? `<p><a href="${escapeHtml(input.acceptUrl)}">Accept the invitation</a></p>`
          : `<p>${escapeHtml(line)}</p>`,
      )
      .join('\n'),
  };
}
