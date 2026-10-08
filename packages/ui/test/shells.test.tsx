import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ShellPreview, shellNames } from '../src/gallery';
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
});
