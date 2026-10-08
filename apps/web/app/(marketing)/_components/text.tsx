/**
 * Renders catalogue text and blocks. Gated text goes through @pantheons/ui `Gate`, which is
 * server-rendered: only the chosen variant reaches the HTML, so a pre-live page never ships the
 * live claim (`23` §4.2, CNT-2).
 */
import { Gate, Table, Td, Th } from '@pantheons/ui';
import type { ReactNode } from 'react';
import type { Block, Gated, Text } from '../../../content/schema';
import { combinedClaimability } from '../_lib/commitments';

export function CopyGate({ value, as = 'span' }: { value: Gated; as?: 'span' | 'div' }) {
  const [first] = value.gate;
  if (!first) return null;
  return (
    <Gate
      commitment={first}
      gateKey={value.key}
      claimability={combinedClaimability(value.gate)}
      live={value.live}
      prelive={value.prelive}
      as={as}
    />
  );
}

/** Inline text: a plain string or a gated string. */
export function T({ value }: { value: Text | undefined }): ReactNode {
  if (value === undefined) return null;
  if (typeof value === 'string') return value;
  return <CopyGate value={value} />;
}

/** Plain-text form of a value for attributes and metadata: always the pre-live variant. */
export function plainText(value: Text): string {
  return typeof value === 'string' ? value : value.prelive;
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
    return (
      <Table caption={caption} className="mk-table">
        <thead>
          <tr>
            {head.map((h) => (
              <Th key={h}>{h}</Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri}>
              {row.map((cell, ci) =>
                ci === 0 ? (
                  <Th key={ci} scope="row">
                    <T value={cell} />
                  </Th>
                ) : (
                  <Td key={ci}>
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
