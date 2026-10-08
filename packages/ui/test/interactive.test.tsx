import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog, DialogTrigger, Tabs, ToastButton, ToastProvider } from '../src';
import { expectNoAxeViolations } from './axe';

const items = [
  { id: 'a', label: 'Standard', content: <p>Panel A</p> },
  { id: 'b', label: 'Examples', content: <p>Panel B</p> },
  { id: 'c', label: 'Notes', content: <p>Panel C</p> },
];

describe('Tabs', () => {
  it('server render shows every panel under a heading (works with JS off)', () => {
    const html = renderToString(<Tabs label="Panels" items={items} />);
    expect(html).toContain('Panel A');
    expect(html).toContain('Panel B');
    expect(html).toContain('Panel C');
    expect(html).not.toContain('role="tablist"');
    expect(html).toMatch(/<h3[^>]*>Examples<\/h3>/);
  });

  it('becomes an ARIA tab set with arrow, Home and End keys after hydration', async () => {
    const { container } = render(<Tabs label="Panels" items={items} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs[1]!.getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Examples' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Examples' }));
    expect(screen.getByRole('tabpanel').textContent).toBe('Panel B');
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Notes' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Standard' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Notes' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Examples' }));
    expect(screen.getByRole('tabpanel').textContent).toBe('Panel B');
    await expectNoAxeViolations(container);
  });
});

describe('Dialog', () => {
  function Harness({ onClose }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        <Dialog
          open={open}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
          title="Query this line"
          description="Tell us what is wrong."
          footer={<button type="button">Send</button>}
        >
          <p>Body</p>
        </Dialog>
      </>
    );
  }

  it('opens modally with a labelled name and description, closes with the close button and Esc', async () => {
    const onClose = vi.fn();
    const { container } = render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = container.querySelector('dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(
      screen.getByRole('dialog', { name: 'Query this line' }).getAttribute('aria-describedby'),
    ).toBeTruthy();
    await expectNoAxeViolations(container);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(opener);
    fireEvent.click(opener);
    act(() => {
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(dialog.hasAttribute('open')).toBe(false);
  });

  it('DialogTrigger opens and closes from its footer', () => {
    render(
      <DialogTrigger
        triggerLabel="Report a problem"
        title="Report a problem"
        footer={(close) => (
          <button type="button" onClick={close}>
            Done
          </button>
        )}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
    expect(document.querySelector('dialog')!.hasAttribute('open')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(document.querySelector('dialog')!.hasAttribute('open')).toBe(false);
  });
});

describe('Toast', () => {
  it('announces politely and dismisses by button and by timeout', async () => {
    vi.useFakeTimers();
    const { container } = render(
      <ToastProvider>
        <ToastButton
          label="Save"
          toast={{ message: 'Draft saved', tone: 'standing', duration: 1000 }}
        />
      </ToastProvider>,
    );
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(region.textContent).toContain('Draft saved');
    act(() => {
      vi.advanceTimersByTime(1001);
    });
    expect(region.textContent).not.toContain('Draft saved');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(region.textContent).not.toContain('Draft saved');
    vi.useRealTimers();
    await expectNoAxeViolations(container);
  });
});
