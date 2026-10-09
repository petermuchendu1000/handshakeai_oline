import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ShellPreview, shellNames } from '../src/gallery';
import { MarketingFooter, MarketingShell } from '../src/shells/Shells';
import { expectNoAxeViolations } from './axe';

describe('shells', () => {
  for (const name of shellNames) {
    it(`${name} shell has one main landmark, a skip link, labelled navigation and passes axe`, async () => {
      const { container } = render(
        <ShellPreview name={name} galleryHref="/gallery" environment="local" />,
      );
      expect(container.querySelectorAll('main#main').length).toBe(1);
      expect(screen.getByRole('link', { name: 'Skip to content' }).getAttribute('href')).toBe(
        '#main',
      );
      for (const nav of screen.getAllByRole('navigation'))
        expect(nav.getAttribute('aria-label')).toBeTruthy();
      expect(screen.getByText('Local environment · synthetic data')).toBeTruthy();
      await expectNoAxeViolations(container, { page: true });
    });
  }

  it('practitioner rail shows Standing with a status dot and marks the current page', () => {
    render(<ShellPreview name="practitioner" galleryHref="/gallery" />);
    const rail = screen.getByRole('navigation', { name: 'App' });
    expect(within(rail).getByRole('link', { name: /Standing/ }).textContent).toContain(
      'Good Standing',
    );
    expect(within(rail).getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('navigation', { name: 'App tabs' })).toBeTruthy();
  });

  it('workspace shell exposes the W §0.13 landmarks and a meter', () => {
    render(<ShellPreview name="workspace" galleryHref="/gallery" />);
    expect(screen.getByRole('navigation', { name: 'Questions' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Standard' })).toBeTruthy();
    expect(screen.getByRole('meter')).toBeTruthy();
  });

  it('lab shell defaults to the dark lab mood; marketing has one primary CTA in the header bar', () => {
    const { container } = render(<ShellPreview name="lab" galleryHref="/gallery" />);
    expect(container.querySelector('.pa-lshell')!.getAttribute('data-theme')).toBe('dark');
    const m = render(<ShellPreview name="marketing" galleryHref="/gallery" />);
    const bar = m.container.querySelector('.pa-mshell__actions')!;
    expect(bar.querySelectorAll('.pa-button--primary').length).toBe(1);
  });

  it('ops shell shows role, environment and breach counts', () => {
    render(<ShellPreview name="ops" galleryHref="/gallery" />);
    expect(screen.getByText(/Acting as/)).toBeTruthy();
    expect(screen.getByText('Staging')).toBeTruthy();
    expect(screen.getByText('breached', { exact: false })).toBeTruthy();
  });

  describe('marketing shell options', () => {
    const base = {
      audience: 'practitioners' as const,
      audienceHrefs: { practitioners: '/practitioners', labs: '/labs' },
      nav: [{ href: '/briefs', label: 'Open briefs' }],
      signIn: { href: '/sign-in', label: 'Sign in' },
    };
    const columns = [
      { title: 'Practitioners', links: [{ href: '/briefs', label: 'Open briefs' }] },
      { title: 'AI labs', links: [{ href: '/labs', label: 'For AI labs' }] },
    ];

    it('hides the header action when no cta is given and passes className through', () => {
      const { container } = render(
        <MarketingShell {...base} className="page-hook">
          <p>Body</p>
        </MarketingShell>,
      );
      const root = container.querySelector('.pa-mshell')!;
      expect(root.classList.contains('page-hook')).toBe(true);
      expect(container.querySelectorAll('.pa-mshell__actions .pa-button').length).toBe(0);
      expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0);
    });

    it('focus variant shows wordmark, Back and a minimal legal row only, and passes axe', async () => {
      const { container } = render(
        <MarketingShell
          variant="focus"
          back={{ href: '/labs', label: 'Back' }}
          legal={[{ href: '/legal/privacy', label: 'Privacy' }]}
          entityLine="Sample entity line"
          skipLabel="Skip to the form"
        >
          <h1>Scope a project</h1>
        </MarketingShell>,
      );
      expect(container.querySelector('.pa-mshell--focus')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/labs');
      expect(screen.getByRole('link', { name: 'Skip to the form' }).getAttribute('href')).toBe('#main');
      expect(screen.queryByRole('navigation')).toBeNull();
      expect(container.querySelector('.pa-mshell__menu')).toBeNull();
      expect(container.querySelector('.pa-mfooter__columns')).toBeNull();
      expect(screen.getByRole('link', { name: 'Privacy' })).toBeTruthy();
      expect(screen.getByText('Sample entity line')).toBeTruthy();
      await expectNoAxeViolations(container, { page: true });
    });

    it('focus variant without back or legal renders the wordmark only', () => {
      const { container } = render(
        <MarketingShell variant="focus">
          <p>Body</p>
        </MarketingShell>,
      );
      expect(container.querySelector('.pa-mshell__back')).toBeNull();
      expect(container.querySelector('footer')).toBeNull();
      expect(screen.getByRole('link', { name: 'Pantheons AI' })).toBeTruthy();
    });

    it('footer has a closed-by-default <details> accordion for mobile and passes axe', async () => {
      const { container } = render(
        <MarketingShell
          {...base}
          footer={
            <MarketingFooter
              columns={columns}
              legal={[{ href: '/legal/terms', label: 'Terms' }]}
              entityLine="Sample entity line"
            />
          }
        >
          <p>Body</p>
        </MarketingShell>,
      );
      const accordion = screen.getByRole('navigation', { name: 'Site sections' });
      const groups = accordion.querySelectorAll('details.pa-mfooter__group');
      expect(groups.length).toBe(columns.length);
      for (const g of groups) expect(g.hasAttribute('open')).toBe(false);
      expect([...groups].map((g) => g.querySelector('summary')!.textContent)).toEqual([
        'Practitioners',
        'AI labs',
      ]);
      expect(within(accordion).getByRole('link', { name: 'For AI labs' }).getAttribute('href')).toBe(
        '/labs',
      );
      await expectNoAxeViolations(container, { page: true });
    });
  });
});
