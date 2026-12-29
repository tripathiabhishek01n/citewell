// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { describe, expect, it } from 'vitest';
import { begin, reduce } from '../src/app/answer-state.ts';
import { readEvents } from '../src/app/backend.ts';
import { cells, segments } from '../src/app/highlight.ts';
import { parseBlocks, readable } from '../src/core/parse.ts';
import { splitSentences } from '../src/core/sentences.ts';
import type { AnswerEvent, Citation } from '../src/core/types.ts';
import { randomDocument } from './helpers.ts';

describe('highlighting', () => {
  it('covers exactly the cited sentence, through bold text and links', () => {
    const text = 'Before. You get **eight** [days](https://x.test) off. After.';
    const [block] = parseBlocks(text, 'markdown');
    const start = text.indexOf('You');
    const parts = segments(block!, [{ start, end: text.indexOf(' After'), number: 1 }]);
    expect(parts.filter((p) => p.mark === 1).map((p) => p.text).join('')).toBe('You get eight days off.');
    expect(parts.filter((p) => p.mark === null).map((p) => p.text).join('')).toBe('Before.  After.');
    expect(parts.find((p) => p.text === 'eight')!.styles).toEqual(['strong']);
  });

  it('never loses or repeats visible text on random documents', () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const block of parseBlocks(randomDocument(seed), 'markdown')) {
        const marks = splitSentences(block.mask).map((s, i) => ({ start: block.start + s.start, end: block.start + s.end, number: i + 1 }));
        const parts = block.type === 'row' ? cells(block).flatMap((c) => segments(c, marks)) : segments(block, marks);
        const squash = (s: string) => s.replace(/[\s·]+/g, '');
        expect(squash(parts.map((p) => p.text).join(''))).toBe(squash(readable(block.mask)));
      }
    }
  });
});

describe('answer state', () => {
  const citation = (start: number): Citation => ({ docId: 'a', docName: 'A', passageId: 'a:0', headings: [], start, end: start + 5, quote: 'x' });
  const run = (events: AnswerEvent[]) => events.reduce(reduce, begin('q'));

  it('joins streamed text and gives a sentence cited twice one number', () => {
    const state = run([
      { type: 'text', claim: 0, text: 'Eight ' },
      { type: 'text', claim: 0, text: 'days' },
      { type: 'citation', claim: 0, citation: citation(0) },
      { type: 'text', claim: 1, text: ' and more' },
      { type: 'citation', claim: 1, citation: citation(9) },
      { type: 'citation', claim: 1, citation: citation(0) },
      { type: 'done', model: null, truncated: false },
    ]);
    expect(state.claims).toEqual([{ text: 'Eight days', refs: [1] }, { text: ' and more', refs: [2, 1] }]);
    expect(state.citations).toHaveLength(2);
    expect(state.status).toBe('answered');
  });

  it('keeps not-found and failed after the stream ends', () => {
    expect(run([{ type: 'not-found', closest: null }, { type: 'done', model: null, truncated: false }]).status).toBe('not-found');
    expect(run([{ type: 'error', message: 'no' }]).status).toBe('failed');
  });
});

it('reads an event stream however the bytes are split', async () => {
  const events: AnswerEvent[] = [{ type: 'text', claim: 0, text: 'नमस्ते 😀\n\nहाँ' }, { type: 'done', model: null, truncated: false }];
  const bytes = new TextEncoder().encode(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  for (const size of [1, 3, 7, 1000]) {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
        controller.close();
      },
    });
    const seen: AnswerEvent[] = [];
    for await (const event of readEvents(body)) seen.push(event);
    expect(seen).toEqual(events);
  }
});
