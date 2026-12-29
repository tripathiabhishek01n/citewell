// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { describe, expect, it } from 'vitest';
import { loadSamples } from '../samples/load.ts';
import { chunk } from '../src/core/chunk.ts';
import { ExtractiveAnswerer } from '../src/core/extractive.ts';
import { Library } from '../src/core/library.ts';
import { HIDDEN, parseBlocks, readable } from '../src/core/parse.ts';
import { splitSentences } from '../src/core/sentences.ts';
import type { DocFormat } from '../src/core/types.ts';
import { collect, doc, randomDocument } from './helpers.ts';

const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1);
const FORMATS: DocFormat[] = ['markdown', 'text'];
const loneSurrogate = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

describe('offset integrity on random documents', () => {
  it('keeps every block mask aligned with the source, character for character', () => {
    for (const format of FORMATS) {
      for (const seed of SEEDS) {
        const source = randomDocument(seed);
        let previousEnd = 0;
        for (const block of parseBlocks(source, format)) {
          expect(block.start).toBeGreaterThanOrEqual(previousEnd);
          previousEnd = block.end;
          const raw = source.slice(block.start, block.end);
          expect(block.mask.length).toBe(raw.length);
          for (let i = 0; i < raw.length; i++) {
            // A mask may only hide a character or blank it out. It may never change or move one.
            if (block.mask[i] !== raw[i]) expect([HIDDEN, '\u0001', ' ']).toContain(block.mask[i]);
          }
          for (const range of block.inline) {
            expect(range.start).toBeGreaterThanOrEqual(block.start);
            expect(range.end).toBeLessThanOrEqual(block.end);
          }
        }
      }
    }
  });

  it('splits into ordered sentences that cover all visible text and never cut a character in half', () => {
    for (const seed of SEEDS) {
      const source = randomDocument(seed);
      for (const block of parseBlocks(source, 'markdown')) {
        const spans = splitSentences(block.mask);
        let from = 0;
        for (const span of spans) {
          expect(span.start).toBeGreaterThanOrEqual(from);
          expect(span.end).toBeGreaterThan(span.start);
          expect(readable(block.mask.slice(from, span.start)).replace(/[·\ufeff\s]/g, '')).toBe('');
          expect(block.mask.slice(span.start, span.end)).not.toMatch(loneSurrogate);
          from = span.end;
        }
        expect(readable(block.mask.slice(from)).replace(/[·\ufeff\s]/g, '')).toBe('');
      }
    }
  });

  it('puts every sentence in exactly one passage, inside that passage', () => {
    for (const format of FORMATS) {
      for (const seed of SEEDS) {
        let last = 0;
        for (const passage of chunk(doc(randomDocument(seed), { format }))) {
          expect(passage.start).toBe(passage.sentences[0]!.start);
          expect(passage.end).toBe(passage.sentences.at(-1)!.end);
          for (const s of passage.sentences) {
            expect(s.start).toBeGreaterThanOrEqual(last);
            last = s.end;
          }
        }
      }
    }
  });

  it('returns citations whose quote is the source slice, through the whole answer path', async () => {
    const questions = ['refund ticket crew', 'यात्रा टिकट वापसी', 'café Zürich 東京', 'harbour ferry?'];
    let checked = 0;
    for (const seed of SEEDS.slice(0, 80)) {
      const docs = [doc(randomDocument(seed), { id: 'a' }), doc(randomDocument(seed + 1000), { id: 'b', format: 'text' })];
      const library = await Library.build(docs);
      for (const question of questions) {
        for (const event of await collect(new ExtractiveAnswerer(0.1).answer(question, library))) {
          if (event.type !== 'citation') continue;
          const { docId, start, end, quote } = event.citation;
          expect(quote).toBe(docs.find((d) => d.id === docId)!.text.slice(start, end));
          expect(quote).not.toBe('');
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });
});

describe('parsing', () => {
  const sentencesOf = (text: string) => chunk(doc(text)).flatMap((p) => p.sentences.map((s) => text.slice(s.start, s.end)));

  it('splits Hindi on the danda', () => {
    expect(sentencesOf('वेतन 28 तारीख़ को आता है। छुट्टी हो तो एक दिन पहले।')).toEqual(['वेतन 28 तारीख़ को आता है।', 'छुट्टी हो तो एक दिन पहले।']);
  });

  it('does not split on abbreviations, decimals or a lower-case continuation', () => {
    expect(sentencesOf('Ask Dr. Rao by 9 a.m. on Monday, e.g. by phone. It costs 3.5 credits.')).toEqual([
      'Ask Dr. Rao by 9 a.m. on Monday, e.g. by phone.',
      'It costs 3.5 credits.',
    ]);
  });

  it('drops leading markup from a span but keeps markup inside it', () => {
    expect(sentencesOf('**Note.** Carry *eight* days.')).toEqual(['Note.', 'Carry *eight* days.']);
    expect(chunk(doc('Carry **up to eight** days, see [the `portal`](https://x.test).'))[0]!.text).toBe('Carry up to eight days, see the portal.');
  });

  it('leaves asterisks inside code and snake_case names alone', () => {
    expect(chunk(doc('Run `a * b * c` on my_long_name now.'))[0]!.text).toBe('Run a * b * c on my_long_name now.');
  });

  it('joins wrapped quote lines without losing offsets', () => {
    const text = '> First line\r\n> goes on. Second one.';
    expect(sentencesOf(text)).toEqual(['First line\r\n> goes on.', 'Second one.']);
    expect(chunk(doc(text))[0]!.text).toBe('First line goes on. Second one.');
  });

  it('gives table rows their header and list items their lead-in as context', () => {
    const table = chunk(doc('| Level | Within |\n| --- | --- |\n| SEV1 | 10 min |'))[0]!;
    expect(table.sentences).toMatchObject([{ text: 'SEV1 · 10 min', context: 'Level · Within' }]);
    const list = chunk(doc('We do not pay for:\n\n- Fines.\n- Upgrades.'))[0]!;
    expect(list.sentences.map((s) => s.context)).toEqual(['', 'We do not pay for:', 'We do not pay for:']);
  });

  it('never lets a passage cross a heading, and records the heading path', () => {
    const passages = chunk(doc('# A\n\nOne.\n\n## B\n\nTwo.\n\n### C\n\nThree.\n\n## D\n\nFour.'));
    expect(passages.map((p) => p.headings)).toEqual([['A'], ['A', 'B'], ['A', 'B', 'C'], ['A', 'D']]);
  });

  it('splits long sections and bounds a wall of text without punctuation', () => {
    const passages = chunk(doc('word '.repeat(2000)));
    expect(passages.length).toBeGreaterThan(5);
    for (const p of passages) for (const s of p.sentences) expect(s.end - s.start).toBeLessThanOrEqual(600);
  });

  it('handles empty and markup-only documents', () => {
    for (const text of ['', '\n\n', '# Only a heading', '---', '```\n```', '**']) {
      for (const p of chunk(doc(text))) expect(p.sentences.length).toBeGreaterThan(0);
    }
  });

  it('parses the plain-text sample into headed passages', () => {
    const passages = chunk(loadSamples().find((d) => d.id === 'working-remotely')!);
    expect(passages.map((p) => p.headings.at(-1))).toContain('Core hours');
  });
});
