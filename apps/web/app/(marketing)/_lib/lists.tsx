/**
 * Shared pieces of the visitor list routes — the M-19 panel waitlist (14 §3.4, §4.3) and 23's topic
 * subscriptions (23 §3.8). Both are lists a VISITOR is on: no account, no session, no cookie. The signed token in
 * the emailed link is the whole authority, so every one of these routes is signed out and works with JavaScript
 * off, and none of them needs or reads a session.
 *
 * Two rules the routes follow, and the reason for each:
 *
 *   A confirmation link may act on GET. That click IS the double opt-in: the person asked for the email on the
 *   form and then proved the address is theirs by opening their own mailbox. Confirming is idempotent, so a second
 *   click (or a mail client that opens the link twice) says the same thing.
 *
 *   An unsubscribe link may NOT act on GET. A link scanner or a prefetch would otherwise take people off lists
 *   they wanted to be on. GET shows a page with one button; the POST that button sends is the same URL a mailbox
 *   provider's own unsubscribe button posts to, which is what RFC 8058 requires (`List-Unsubscribe` with
 *   `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, attached by 22 §4.9 item 3).
 */
import type { ReactNode } from 'react';
import { Banner, Button } from '@pantheons/ui';
import { MarketingSite } from '../_components/site';

/** 303, so a browser turns a POST into a GET of the result page and a refresh cannot repeat the action. */
export function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });
}

/**
 * A mailbox provider's one-click POST wants a plain 2xx and reads no HTML; a person's browser wants the page.
 * Accept is the only thing that distinguishes them (RFC 8058 names no marker of its own).
 */
export function wantsHtml(request: Request): boolean {
  return (request.headers.get('accept') ?? '').includes('text/html');
}

/** 200 with no body: what a provider's one-click request gets, whatever the outcome (it must never see a reason). */
export function quietOk(): Response {
  return new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } });
}

/** The one query parameter a route reads, or null; arrays (a repeated parameter) are refused rather than guessed. */
export function one(params: Record<string, string | string[] | undefined>, name: string): string | null {
  const value = params[name];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * The page these routes render: the public site's own chrome, one statement of what happened, and one way on.
 * Nothing on it names the address or the list in a URL (30 §7: no personal data in a link we might log).
 */
export function ListResultPage({
  title,
  tone,
  children,
  action,
}: {
  title: string;
  tone: 'standing' | 'review' | 'restricted' | 'notice';
  children: ReactNode;
  action?: { href: string; label: string } | undefined;
}) {
  return (
    <MarketingSite audience="practitioners">
      <div className="mk-page mk-narrow">
        <Banner tone={tone} title={title} live="polite">
          {children}
        </Banner>
        {action ? (
          <p className="mk-form__actions">
            <Button href={action.href} variant="secondary">
              {action.label}
            </Button>
          </p>
        ) : null}
      </div>
    </MarketingSite>
  );
}
