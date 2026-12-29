// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import type { DocFormat, Span } from './types.ts';

/**
 * The parser never rewrites the source. Each block carries a `mask`: a string exactly as long as
 * `source.slice(start, end)`, in which markup is replaced one code unit for one code unit. Anything
 * found in the mask at index i therefore sits in the source at `start + i`, whatever the script.
 */
export const HIDDEN = '\u0000'; // markup that should vanish: ** _ ` [ ](url)
export const CELL = '\u0001'; // a table cell boundary

export type InlineStyle = 'strong' | 'em' | 'code' | 'link';

export interface InlineRange extends Span {
  style: InlineStyle;
}

export type BlockType = 'heading' | 'paragraph' | 'item' | 'quote' | 'code' | 'row' | 'rule';

export interface Block extends Span {
  type: BlockType;
  mask: string;
  inline: InlineRange[];
  /** Heading level, or list nesting depth starting at 0. */
  level: number;
  ordered: boolean;
  /** Printed list number, for ordered items. */
  marker: string;
  headerRow: boolean;
}

interface Line extends Span {
  text: string;
}

function splitLines(source: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  while (start <= source.length) {
    let end = source.indexOf('\n', start);
    if (end === -1) end = source.length;
    const contentEnd = end > start && source[end - 1] === '\r' ? end - 1 : end;
    lines.push({ start, end: contentEnd, text: source.slice(start, contentEnd) });
    start = end + 1;
  }
  return lines;
}

const blank = (n: number, char = ' ') => char.repeat(n);

/** Hides inline Markdown inside `mask` and reports which ranges were styled. Offsets stay put. */
function maskInline(mask: string, base: number): { mask: string; inline: InlineRange[] } {
  const chars = mask.split('');
  const inline: InlineRange[] = [];
  const hide = (from: number, to: number) => {
    for (let i = from; i < to; i++) chars[i] = HIDDEN;
  };
  const apply = (pattern: RegExp, style: InlineStyle, protect = false) => {
    const text = chars.join('');
    for (const match of text.matchAll(pattern)) {
      const open = match[1] ?? '';
      const body = match[2] ?? '';
      const at = match.index;
      const bodyStart = at + open.length;
      const bodyEnd = bodyStart + body.length;
      hide(at, bodyStart);
      hide(bodyEnd, at + match[0].length);
      inline.push({ start: base + bodyStart, end: base + bodyEnd, style });
      if (protect) shielded.push([bodyStart, bodyEnd, chars.slice(bodyStart, bodyEnd)]);
      if (protect) for (let i = bodyStart; i < bodyEnd; i++) chars[i] = 'x';
    }
  };
  // Code is lifted out first so that a * inside it is never read as emphasis.
  const shielded: [number, number, string[]][] = [];
  apply(/(`+)([^`]+)\1/g, 'code', true);
  apply(/(!?\[)([^\]\n]+)\]\([^()\s]*(?:\s"[^"]*")?\)/g, 'link');
  apply(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, 'strong');
  apply(/(?<![\p{L}\p{N}*_])([*_])(?=[^\s*_])([^*_\n]*?[^\s*_])\1(?![\p{L}\p{N}])/gu, 'em');
  for (const [from, , original] of shielded) {
    original.forEach((char, i) => (chars[from + i] = char));
  }
  return { mask: chars.join(''), inline };
}

const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(?=\S)/;
const QUOTE = /^ {0,3}> ?/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/;

function parseMarkdown(source: string): Block[] {
  const lines = splitLines(source);
  const blocks: Block[] = [];
  const push = (block: Partial<Block> & Pick<Block, 'type' | 'start' | 'end' | 'mask'>) =>
    blocks.push({ inline: [], level: 0, ordered: false, marker: '', headerRow: false, ...block });

  const isBlank = (line: Line) => line.text.trim() === '';
  const startsBlock = (line: Line) =>
    HEADING.test(line.text) || ITEM.test(line.text) || QUOTE.test(line.text) || FENCE.test(line.text) || RULE.test(line.text);

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) {
      i++;
      continue;
    }

    const fence = FENCE.exec(line.text);
    if (fence) {
      const mark = fence[1]!;
      let j = i + 1;
      while (j < lines.length && !lines[j]!.text.trim().startsWith(mark)) j++;
      const first = lines[i + 1];
      const last = lines[j - 1];
      if (first && last && j > i + 1) {
        push({ type: 'code', start: first.start, end: last.end, mask: source.slice(first.start, last.end) });
      }
      i = j + 1;
      continue;
    }

    const heading = HEADING.exec(line.text);
    if (heading) {
      const title = heading[2]!;
      const offset = line.text.indexOf(title, line.text.indexOf('#') + heading[1]!.length);
      const start = line.start + offset;
      if (title) push({ type: 'heading', level: heading[1]!.length, start, end: start + title.length, ...maskInline(title, start) });
      i++;
      continue;
    }

    if (RULE.test(line.text)) {
      push({ type: 'rule', start: line.start, end: line.end, mask: blank(line.end - line.start) });
      i++;
      continue;
    }

    const next = lines[i + 1];
    if (line.text.includes('|') && next && TABLE_DIVIDER.test(next.text)) {
      let j = i;
      while (j < lines.length && lines[j]!.text.includes('|')) {
        const row = lines[j]!;
        if (j !== i + 1) {
          const lead = /^\s*\|?\s*/.exec(row.text)![0].length;
          const tail = /\s*\|?\s*$/.exec(row.text)![0].length;
          const start = row.start + lead;
          const end = Math.max(start, row.end - tail);
          if (end > start) {
            const { mask, inline } = maskInline(source.slice(start, end), start);
            push({ type: 'row', start, end, mask: mask.replace(/\|/g, CELL), inline, headerRow: j === i });
          }
        }
        j++;
      }
      i = j;
      continue;
    }

    // Paragraphs, list items and quotes may all run over several lines.
    const item = ITEM.exec(line.text);
    const quote = !item && QUOTE.test(line.text);
    const start = line.start + (item?.[0].length ?? (quote ? QUOTE.exec(line.text)![0].length : /^\s*/.exec(line.text)![0].length));
    let mask = source.slice(start, line.end);
    let end = line.end;
    let j = i + 1;
    while (j < lines.length && !isBlank(lines[j]!)) {
      const more = lines[j]!;
      const prefix = quote ? (QUOTE.exec(more.text)?.[0].length ?? 0) : 0;
      if (startsBlock(more) && !(quote && prefix > 0)) break;
      mask += blank(more.start - end) + blank(prefix) + source.slice(more.start + prefix, more.end);
      end = more.end;
      j++;
    }
    const trailing = /\s*$/.exec(mask)![0].length;
    mask = mask.slice(0, mask.length - trailing);
    end -= trailing;
    if (mask) {
      const marker = item?.[2] ?? '';
      push({
        type: item ? 'item' : quote ? 'quote' : 'paragraph',
        level: item ? Math.floor(item[1]!.replace(/\t/g, '    ').length / 2) : 0,
        ordered: /\d/.test(marker),
        marker,
        start,
        end,
        ...maskInline(mask, start),
      });
    }
    i = j;
  }
  return blocks;
}

/** Plain text: paragraphs are split by blank lines, and a short line standing alone is a heading. */
function parseText(source: string): Block[] {
  const lines = splitLines(source);
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i]!.text.trim() === '') {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < lines.length && lines[j + 1]!.text.trim() !== '') j++;
    const lead = /^\s*/.exec(lines[i]!.text)![0].length;
    const start = lines[i]!.start + lead;
    const raw = source.slice(start, lines[j]!.end);
    const mask = raw.trimEnd();
    const alone = i === j && mask.length <= 60 && !/[.!?:;,।]$/u.test(mask) && j < lines.length - 1;
    blocks.push({
      type: alone ? 'heading' : 'paragraph',
      level: alone ? (blocks.length === 0 ? 1 : 2) : 0,
      start,
      end: start + mask.length,
      mask,
      inline: [],
      ordered: false,
      marker: '',
      headerRow: false,
    });
    i = j + 1;
  }
  return blocks;
}

export function parseBlocks(source: string, format: DocFormat): Block[] {
  return format === 'markdown' ? parseMarkdown(source) : parseText(source);
}

/** Turns a piece of mask into readable text. The result is for people and indexes, never for offsets. */
export function readable(mask: string): string {
  return mask.replaceAll(HIDDEN, '').replaceAll(CELL, ' · ').replace(/\s+/g, ' ').trim();
}
