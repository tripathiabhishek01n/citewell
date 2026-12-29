// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { Fragment, memo, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { parseBlocks, type Block } from '../core/parse.ts';
import type { Citation, SourceDoc } from '../core/types.ts';
import { cells, segments, type Mark, type Segment } from './highlight.ts';

interface Props {
  docs: SourceDoc[];
  doc: SourceDoc | null;
  citations: Citation[];
  selected: number | null;
  /** False while the small-screen layout is showing the answer instead. */
  visible: boolean;
  onOpen: (id: string) => void;
  onSelect: (number: number) => void;
  onRemove: (doc: SourceDoc) => void;
  onAdd: () => void;
}

export function Reader({ docs, doc, citations, selected, visible, onOpen, onSelect, onRemove, onAdd }: Props) {
  const page = useRef<HTMLDivElement>(null);
  const settled = useRef(false);
  const blocks = useMemo(() => (doc ? parseBlocks(doc.text, doc.format) : []), [doc]);
  const marks = useMemo<Mark[]>(
    () => citations.flatMap((c, i) => (c.docId === doc?.id ? [{ start: c.start, end: c.end, number: i + 1 }] : [])),
    [citations, doc],
  );

  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const target = selected === null ? null : root.querySelector(`mark[data-mark="${selected}"]`);
    const calm = !settled.current || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (target) {
      target.scrollIntoView({ block: 'center', behavior: calm ? 'instant' : 'smooth' });
      settled.current = true;
    } else {
      root.scrollTo({ top: 0 });
    }
  }, [selected, doc, marks, visible]);

  return (
    <>
      <nav className="shelf" aria-label="Choose a document">
        {docs.map((d) => (
          <button key={d.id} type="button" aria-current={d.id === doc?.id ? 'page' : undefined} onClick={() => onOpen(d.id)}>
            {d.name}
          </button>
        ))}
      </nav>
      <div className="page" ref={page} tabIndex={0} role="region" aria-label={doc ? `Text of ${doc.name}` : 'No document'}>
        {doc ? (
          <article lang={/[ऀ-ॿ]/.test(doc.name) ? 'hi' : undefined}>
            <div className="provenance">
              <span>{doc.sample ? 'Sample document. Pellworth is a made-up company.' : 'Added by you.'}</span>
              <button type="button" className="link" onClick={() => onRemove(doc)}>
                Remove
              </button>
            </div>
            <Body blocks={blocks} marks={marks} selected={selected} onSelect={onSelect} />
          </article>
        ) : (
          <div className="empty">
            <p>There are no documents to read.</p>
            <button type="button" className="primary" onClick={onAdd}>
              Add a document
            </button>
          </div>
        )}
      </div>
    </>
  );
}

interface BodyProps {
  blocks: Block[];
  marks: Mark[];
  selected: number | null;
  onSelect: (number: number) => void;
}

/** Renders the parsed blocks as React elements. No HTML from a document is ever inserted. */
const Body = memo(function Body({ blocks, marks, selected, onSelect }: BodyProps) {
  const styled = (segment: Segment): ReactNode =>
    segment.styles.reduce<ReactNode>((inner, style) => {
      if (style === 'strong') return <strong>{inner}</strong>;
      if (style === 'em') return <em>{inner}</em>;
      if (style === 'code') return <code>{inner}</code>;
      return <span className="was-link">{inner}</span>;
    }, segment.text);

  const numbered = new Set<number>();
  const isFirst = (mark: number) => !numbered.has(mark) && Boolean(numbered.add(mark));

  const text = (block: Block) =>
    segments(block, marks).map((segment) =>
      segment.mark === null ? (
        <Fragment key={segment.start}>{styled(segment)}</Fragment>
      ) : (
        <mark key={segment.start} data-mark={segment.mark} data-first={isFirst(segment.mark) || undefined} data-selected={segment.mark === selected || undefined} onClick={() => onSelect(segment.mark!)}>
          {styled(segment)}
        </mark>
      ),
    );

  const out: ReactNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    const key = block.start;
    if (block.type === 'row') {
      const rows: Block[] = [];
      while (blocks[i]?.type === 'row' && (rows.length === 0 || !blocks[i]!.headerRow)) rows.push(blocks[i++]!);
      i--;
      const [head, ...rest] = rows[0]!.headerRow ? rows : [null, ...rows];
      out.push(
        <div className="table" key={key}>
          <table>
            {head && (
              <thead>
                <tr>
                  {cells(head).map((c) => (
                    <th key={c.start} scope="col">
                      {text(c)}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {rest.map((row) => (
                <tr key={row!.start}>
                  {cells(row!).map((c) => (
                    <td key={c.start}>{text(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (block.type === 'item') {
      const items: Block[] = [];
      while (blocks[i]?.type === 'item') items.push(blocks[i++]!);
      i--;
      out.push(
        <ul key={key}>
          {items.map((item) => (
            <li key={item.start} style={{ marginInlineStart: `${item.level * 1.25}rem` }} data-marker={item.ordered ? item.marker : '–'}>
              {text(item)}
            </li>
          ))}
        </ul>,
      );
    } else if (block.type === 'heading') {
      const Tag = block.level === 1 ? 'h2' : block.level === 2 ? 'h3' : 'h4';
      out.push(<Tag key={key}>{text(block)}</Tag>);
    } else if (block.type === 'quote') {
      out.push(<blockquote key={key}>{text(block)}</blockquote>);
    } else if (block.type === 'code') {
      out.push(<pre key={key}>{text(block)}</pre>);
    } else if (block.type === 'rule') {
      out.push(<hr key={key} />);
    } else {
      out.push(<p key={key}>{text(block)}</p>);
    }
  }
  return <>{out}</>;
});
