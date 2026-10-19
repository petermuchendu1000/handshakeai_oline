/**
 * Renders catalogue text and blocks. Gated text goes through @pantheons/ui `Gate`, which is
 * server-rendered: only the chosen variant reaches the HTML, so a pre-live page never ships the
 * live claim (`23` §4.2, CNT-2).
 */
import { Gate, Table, Td, Th } from '@pantheons/ui';
import type { ReactNode } from 'react';
import { isLaunched, type Block, type Gated, type Launched, type Text } from '../../../content/schema';
import { combinedClaimability, previewBuild } from '../_lib/commitments';

/**
 * `**like this**` inside a catalogue string renders as `<strong>`.
 *
 * The words stay in the catalogue and only the emphasis is markup (`00` §13: every UI string lives
 * in a catalogue, never in JSX), so putting a phrase in bold is a copy change and not a code
 * change. M-01's hero is the first to need it: its lede states a fact in plain weight and the two
 * promises that follow in bold, inside one flowing sentence, which two paragraphs cannot do.
 *
 * `Gate` reads a variant's words by walking its children, so a gated string keeps working: the
 * CNT-GATE check still compares what each variant says, markers or not.
 */
export function emphasise(text: string): ReactNode {
  if (!text.includes('**')) return text;
  // An odd index is what sat between a pair of markers; an unpaired marker stays literal text.
  return text
    .split(/\*\*(.+?)\*\*/gs)
    .map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

export function CopyGate({ value, as = 'span' }: { value: Gated; as?: 'span' | 'div' }) {
  const [first] = value.gate;
  if (!first) return null;
  return (
    <Gate
      commitment={first}
      gateKey={value.key}
      claimability={combinedClaimability(value.gate)}
      live={emphasise(value.live)}
      prelive={emphasise(value.prelive)}
      as={as}
    />
  );
}

/**
 * A sentence that changes at launch (`isLaunched`): the pre-launch wording, or the running wording
 * in a preview build. Chosen on the server, so only one of the two ever reaches the HTML.
 */
function launchedText(value: Launched): string {
  return previewBuild() ? value.live : value.prelaunch;
}

/** Inline text: a plain string, a gated string, or a sentence that changes at launch. */
export function T({ value }: { value: Text | undefined }): ReactNode {
  if (value === undefined) return null;
  if (typeof value === 'string') return emphasise(value);
  if (isLaunched(value)) return emphasise(launchedText(value));
  return <CopyGate value={value} />;
}

/**
 * A page's `strings` record resolved for this build, so a bespoke layout keeps reading plain strings out of it
 * while the catalogue is free to carry a launch pair for the few lines that say whether we have opened.
 */
export function resolveStrings(strings: Readonly<Record<string, Text>>): Record<string, string> {
  return Object.fromEntries(Object.entries(strings).map(([k, v]) => [k, plainText(v)]));
}

/** Plain-text form of a value for attributes and metadata: the variant this build renders. */
export function plainText(value: Text): string {
  if (typeof value === 'string') return value.replace(/\*\*/g, '');
  const text = isLaunched(value) ? launchedText(value) : value.prelive;
  return text.replace(/\*\*/g, '');
}

function blockKey(block: Block, index: number): string {
  return `${Object.keys(block)[0] ?? 'b'}-${index}`;
}

export function Blocks({ blocks }: { blocks: readonly Block[] }) {
  return (
    <>
      {blocks.map((block, i) => (
        <BlockView key={blockKey(block, i)} block={block} />
      ))}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  if ('p' in block) {
    return (
      <p className="mk-p">
        <T value={block.p} />
      </p>
    );
  }
  if ('h3' in block) return <h3 className="pa-h3 mk-h3">{block.h3}</h3>;
  if ('list' in block) {
    const items = block.list.map((item, i) => (
      <li key={i}>
        <T value={item} />
      </li>
    ));
    return block.ordered ? (
      <ol className="mk-list mk-list--ordered">{items}</ol>
    ) : (
      <ul className="mk-list">{items}</ul>
    );
  }
  if ('aside' in block) {
    return (
      <p className="mk-aside">
        <T value={block.aside} />
      </p>
    );
  }
  if ('callout' in block) {
    return (
      <div className="mk-callout">
        {block.callout.title ? <p className="mk-callout__title">{block.callout.title}</p> : null}
        {block.callout.body.map((t, i) => (
          <p key={i} className="mk-p">
            <T value={t} />
          </p>
        ))}
      </div>
    );
  }
  if ('table' in block) {
    const { caption, head, rows } = block.table;
    // A row of two is a label and a sentence, so on a phone it stacks instead of squeezing into two columns.
    // A wider row keeps its columns and scrolls: there the heading is what tells you the cell means.
    const pairs = head.length === 2;
    // Stacking is `display: block`, and a table laid out as blocks loses its table semantics in the browser's
    // accessibility tree. So a stacking table says out loud the roles it already had. Each one matches the
    // native mapping of the element it sits on, which makes them true at every width, not a mobile patch.
    const role = (name: string) => (pairs ? { role: name } : {});
    return (
      <Table
        caption={<T value={caption} />}
        regionLabel={plainText(caption)}
        className={pairs ? 'mk-table mk-table--pairs' : 'mk-table'}
        {...role('table')}
      >
        <thead {...role('rowgroup')}>
          <tr {...role('row')}>
            {head.map((h) => (
              <Th key={h} {...role('columnheader')}>
                {h}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody {...role('rowgroup')}>
          {rows.map((row, ri) => (
            <tr key={ri} {...role('row')}>
              {row.map((cell, ci) =>
                ci === 0 ? (
                  <Th key={ci} scope="row" {...role('rowheader')}>
                    <T value={cell} />
                  </Th>
                ) : (
                  <Td key={ci} {...role('cell')}>
                    <T value={cell} />
                  </Td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </Table>
    );
  }
  if ('dl' in block) {
    return (
      <dl className="mk-dl">
        {block.dl.map((row) => (
          <div key={row.term} className="mk-dl__row">
            <dt>{row.term}</dt>
            <dd>
              <T value={row.def} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <ul className="mk-linklist">
      {block.links.map((l) => (
        <li key={l.href}>
          <a href={l.href} className="pa-link pa-link--arrow">
            {l.label} <span aria-hidden="true">→</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
