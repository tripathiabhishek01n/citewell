// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { CELL, HIDDEN, type Block, type InlineStyle } from '../core/parse.ts';
import type { Span } from '../core/types.ts';

export interface Mark extends Span {
  number: number;
}

export interface Segment extends Span {
  text: string;
  styles: InlineStyle[];
  mark: number | null;
}

/**
 * Cuts a block into runs that share the same styling and citation. Marks are matched by source
 * offset, so a highlight covers the cited sentence even when it runs through bold text or a link.
 */
export function segments(block: Block, marks: Mark[]): Segment[] {
  const cuts = new Set([block.start, block.end]);
  // A table cell keeps its whole row's inline ranges, so some of them lie outside this block.
  const inside = (span: Span) => span.start < block.end && span.end > block.start;
  const touching = marks.filter(inside);
  for (const range of [...block.inline.filter(inside), ...touching]) {
    cuts.add(Math.max(block.start, range.start));
    cuts.add(Math.min(block.end, range.end));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const start = points[i]!;
    const end = points[i + 1]!;
    const text = block.mask.slice(start - block.start, end - block.start).replaceAll(HIDDEN, '').replaceAll(CELL, '');
    if (text === '') continue;
    out.push({
      start,
      end,
      text,
      styles: block.inline.filter((r) => r.start <= start && r.end >= end).map((r) => r.style),
      mark: touching.find((m) => m.start <= start && m.end >= end)?.number ?? null,
    });
  }
  return out;
}

/** Splits a table row into cells that keep their own offsets, so each can be highlighted. */
export function cells(row: Block): Block[] {
  const out: Block[] = [];
  let from = 0;
  for (let i = 0; i <= row.mask.length; i++) {
    if (i < row.mask.length && row.mask[i] !== CELL) continue;
    const mask = row.mask.slice(from, i);
    out.push({ ...row, mask, start: row.start + from, end: row.start + i });
    from = i + 1;
  }
  return out;
}
