'use client';

import {
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cx } from '../internal/cx';
import { Heading, type HeadingLevel } from './Heading';

const noopSubscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export type TabItem = { id: string; label: string; content: ReactNode };

export type TabsProps = {
  items: readonly TabItem[];
  label: string;
  defaultTabId?: string;
  /** Heading level used for each panel title when JavaScript is off (all panels shown). */
  fallbackHeadingLevel?: HeadingLevel;
  className?: string;
};

/**
 * In-page tabs (WAI-ARIA tabs pattern: roving tabindex, arrow keys, Home/End).
 * Progressive enhancement: the server render shows every panel under its own heading,
 * so the content is all there with JS off; after hydration it becomes a tab set.
 * For page-level sections prefer <TabNav> (URL-driven).
 */
export function Tabs({
  items,
  label,
  defaultTabId,
  fallbackHeadingLevel = 3,
  className,
}: TabsProps) {
  const base = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  // false on the server and during hydration, true once running in the browser.
  const enhanced = useSyncExternalStore(noopSubscribe, clientSnapshot, serverSnapshot);
  const [active, setActive] = useState(defaultTabId ?? items[0]?.id);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (!enhanced) {
    return (
      <div className={cx('pa-tabs', 'pa-tabs--static', className)}>
        {items.map((item) => (
          <section
            key={item.id}
            className="pa-tabs__panel"
            aria-labelledby={`${base}-${item.id}-h`}
          >
            <Heading
              level={fallbackHeadingLevel}
              id={`${base}-${item.id}-h`}
              className="pa-tabs__fallback-title"
            >
              {item.label}
            </Heading>
            {item.content}
          </section>
        ))}
      </div>
    );
  }

  const index = Math.max(
    0,
    items.findIndex((i) => i.id === active),
  );
  const focusTab = (i: number) => {
    const n = items.length;
    const next = ((i % n) + n) % n;
    const item = items[next];
    if (!item) return;
    setActive(item.id);
    tabRefs.current[next]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight') focusTab(index + 1);
    else if (e.key === 'ArrowLeft') focusTab(index - 1);
    else if (e.key === 'Home') focusTab(0);
    else if (e.key === 'End') focusTab(items.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div className={cx('pa-tabs', className)}>
      <div role="tablist" aria-label={label} className="pa-tabs__list">
        {items.map((item, i) => {
          const selected = i === index;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-${item.id}-tab`}
              aria-selected={selected}
              aria-controls={`${base}-${item.id}-panel`}
              tabIndex={selected ? 0 : -1}
              className="pa-tabs__tab"
              onClick={() => setActive(item.id)}
              onKeyDown={onKeyDown}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {items.map((item, i) => (
        <div
          key={item.id}
          role="tabpanel"
          id={`${base}-${item.id}-panel`}
          aria-labelledby={`${base}-${item.id}-tab`}
          hidden={i !== index}
          // The panel itself takes focus when it has no focusable content (APG).
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="pa-tabs__panel"
        >
          {item.content}
        </div>
      ))}
    </div>
  );
}
