import type { SVGProps } from 'react';
import { cx } from '../internal/cx';

type Glyph = ReadonlyArray<string | { d: string; fill: true }>;

const circle = (cx_: number, cy: number, r: number): string =>
  `M${cx_ - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
const shield = 'M12 3 4.5 6v5.5c0 4.5 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5 7.5-9.5V6z';

/** A 1.5px-stroke line set drawn on a 24px grid (blueprint §3.3 icons), plus our own Standing glyphs and seal. */
const glyphs = {
  home: ['M3 10.5 12 3l9 7.5', 'M5 9.5V21h14V9.5', 'M10 21v-6h4v6'],
  brief: [
    'M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z',
    'M14 3v5h5',
    'M8.5 13h7',
    'M8.5 16.5h7',
  ],
  engagement: [
    'M3.5 8.5a1 1 0 0 1 1-1h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z',
    'M9 7.5v-2a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
    'M3.5 13h17',
  ],
  pay: ['M3 6.5h18v11H3z', circle(12, 12, 2.5), 'M6 9.5v5', 'M18 9.5v5'],
  record: ['M6 3.5h12v17l-6-3.5-6 3.5z', 'M9 8h6'],
  standing: [shield],
  help: [circle(12, 12, 9), 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6', 'M12 17h.01'],
  bell: ['M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z', 'M10 20.5a2 2 0 0 0 4 0'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  'chevron-right': ['M9 6l6 6-6 6'],
  'chevron-left': ['M15 6l-6 6 6 6'],
  'chevron-down': ['M6 9l6 6 6-6'],
  'arrow-right': ['M5 12h14', 'M13 6l6 6-6 6'],
  'arrow-left': ['M19 12H5', 'M11 6l-6 6 6 6'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
  info: [circle(12, 12, 9), 'M12 11v5.5', 'M12 7.5h.01'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  alert: ['M12 4 2.5 20h19z', 'M12 10v4.5', 'M12 17.5h.01'],
  'x-circle': [circle(12, 12, 9), 'M9 9l6 6', 'M15 9l-6 6'],
  x: ['M6 6l12 12', 'M18 6 6 18'],
  lock: ['M6 11h12v9.5H6z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  clock: [circle(12, 12, 9), 'M12 7v5l3 2'],
  pause: ['M9 6v12', 'M15 6v12'],
  flag: ['M5 21V4', 'M5 4h11l-2 4 2 4H5'],
  search: [circle(11, 11, 6.5), 'M16 16l4.5 4.5'],
  user: [circle(12, 8.5, 3.5), 'M5 20c1-3.5 3.8-5 7-5s6 1.5 7 5'],
  folder: ['M3.5 6.5a1 1 0 0 1 1-1H10l2 2h7.5a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z'],
  chart: ['M4 20V4', 'M4 20h16', 'M8 16v-4', 'M12 16V8', 'M16 16v-6'],
  settings: ['M4 7h10', 'M18 7h2', 'M16 5v4', 'M4 17h4', 'M12 17h8', 'M10 15v4'],
  inbox: ['M4 13.5 6.5 5h11l2.5 8.5V19H4z', 'M4 13.5h5l1 2h4l1-2h5'],
  'step-not-started': [circle(12, 12, 7)],
  'step-in-progress': [circle(12, 12, 7), { d: 'M12 5a7 7 0 0 1 0 14z', fill: true }],
  'step-done': [circle(12, 12, 7), 'M8.5 12.2l2.3 2.3 4.7-4.8'],
  'step-attention': [circle(12, 12, 7), 'M12 8.5v4', 'M12 15.5h.01'],
  /* Our own Standing-state glyphs: one shape per state, so meaning never rests on colour. */
  'standing-good_standing': [shield, 'M8.5 12l2.5 2.5 4.5-5'],
  'standing-notice': [shield, 'M12 8v4l2.5 1.5'],
  'standing-review': [
    'M12 4v16',
    'M8 20h8',
    'M5 7h14',
    'M5 7l-2.5 6a2.5 2.5 0 0 0 5 0z',
    'M19 7l-2.5 6a2.5 2.5 0 0 0 5 0z',
  ],
  'standing-restricted': [shield, 'M8.5 12h7'],
  seal: [circle(12, 9.5, 6), circle(12, 9.5, 3), 'M8.5 14.5 7 21l5-2.5 5 2.5-1.5-6.5'],
} as const satisfies Record<string, Glyph>;

export type IconName = keyof typeof glyphs;
export const iconNames = Object.keys(glyphs) as IconName[];

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & {
  name: IconName;
  /** 16, 20 or 24 (blueprint icon sizes). */
  size?: 16 | 20 | 24;
  /** When set, the icon is announced with this label; otherwise it is decorative. */
  title?: string;
};

export function Icon({ name, size = 20, title, className, ...rest }: IconProps) {
  const labelled = title !== undefined && title !== '';
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('pa-icon', className)}
      focusable="false"
      {...(labelled ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
      {...rest}
    >
      {labelled ? <title>{title}</title> : null}
      {(glyphs[name] as Glyph).map((p, i) =>
        typeof p === 'string' ? (
          <path key={i} d={p} />
        ) : (
          <path key={i} d={p.d} fill="currentColor" stroke="none" />
        ),
      )}
    </svg>
  );
}
