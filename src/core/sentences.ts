// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { CELL, HIDDEN } from './parse.ts';
import type { Span } from './types.ts';

const TERMINATOR = /[.!?…।॥。！？]/u;
const FULL_WIDTH = /[。！？]/u;
const CLOSER = /["'”’)\]»]/u;
const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|approx|mr|mrs|ms|dr|prof|st|no|fig|dept|ext|\p{L})\.$/iu;
const MAX_LENGTH = 600;

const isSpace = (char: string | undefined) =>
  char === undefined || char === HIDDEN || char === CELL || char === '\ufeff' || /\s/.test(char);

/**
 * Splits a block mask into sentence spans, relative to the mask. Spans are ordered, never overlap,
 * never start or end on whitespace or markup, and between them cover every visible character.
 */
export function splitSentences(mask: string): Span[] {
  const spans: Span[] = [];
  const emit = (from: number, to: number) => {
    let start = from;
    let end = to;
    while (start < end && isSpace(mask[start])) start++;
    while (end > start && isSpace(mask[end - 1])) end--;
    while (end - start > MAX_LENGTH) {
      let cut = mask.lastIndexOf(' ', start + MAX_LENGTH);
      if (cut <= start) {
        cut = start + MAX_LENGTH;
        // Do not cut between the two halves of a surrogate pair.
        if (/[\udc00-\udfff]/.test(mask[cut]!)) cut--;
      }
      let left = cut;
      while (left > start && isSpace(mask[left - 1])) left--;
      spans.push({ start, end: left });
      start = cut;
      while (start < end && isSpace(mask[start])) start++;
    }
    if (end > start) spans.push({ start, end });
  };

  let from = 0;
  let i = 0;
  while (i < mask.length) {
    const char = mask[i]!;
    if (!TERMINATOR.test(char)) {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < mask.length && (TERMINATOR.test(mask[end]!) || CLOSER.test(mask[end]!) || mask[end] === HIDDEN)) end++;
    const atEnd = end >= mask.length;
    const spaced = atEnd || /\s/.test(mask[end]!);
    let next = end;
    while (next < mask.length && isSpace(mask[next])) next++;
    const continues = next < mask.length && /\p{Ll}/u.test(mask[next]!) && char === '.';
    const abbreviated = char === '.' && !atEnd && ABBREVIATION.test(mask.slice(Math.max(from, i - 12), i + 1));
    if (FULL_WIDTH.test(char) || (spaced && !continues && !abbreviated)) {
      emit(from, end);
      from = end;
    }
    i = end;
  }
  emit(from, mask.length);
  return spans;
}
