// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { beforeAll, describe, expect, it } from 'vitest';
import { calibrate, evaluateAnswers, evaluateRetrieval, QUESTIONS } from '../eval/evaluate.ts';
import { loadSamples } from '../samples/load.ts';
import type { EmbeddingProvider } from '../src/core/embedding.ts';
import { ExtractiveAnswerer, NOT_FOUND_THRESHOLD } from '../src/core/extractive.ts';
import { Library } from '../src/core/library.ts';
import type { AnswerEvent } from '../src/core/types.ts';
import { collect, doc } from './helpers.ts';

let library: Library;
beforeAll(async () => {
  library = await Library.build(loadSamples());
});

const ask = (question: string, threshold?: number) => collect(new ExtractiveAnswerer(threshold).answer(question, library));
const quotes = (events: AnswerEvent[]) => events.flatMap((e) => (e.type === 'citation' ? [e.citation.quote] : []));
const strengthOf = (events: AnswerEvent[]) => events.flatMap((e) => (e.type === 'retrieval' ? [e.strength] : []))[0]!;

describe('extractive answers', () => {
  it('answers a two-part question with one cited sentence per part, in reading order', async () => {
    const found = quotes(await ask('How many unused days can I carry over, and when do they expire?'));
    expect(found.slice(0, 2)).toEqual([
      'You can carry over up to **eight unused days** into the next calendar year.',
      'Carried-over days expire on 31 March.',
    ]);
  });

  it('answers a Hindi question from the Hindi document', async () => {
    expect(quotes(await ask('वेतन किस तारीख़ को आता है?'))[0]).toBe('वेतन हर महीने की 28 तारीख़ को बैंक खाते में आता है।');
  });

  it('gives every claim exactly one citation', async () => {
    for (const q of QUESTIONS) {
      const events = await ask(q.question);
      expect(events.filter((e) => e.type === 'text').length).toBe(quotes(events).length);
      expect(events.at(-1)!.type).toBe('done');
    }
  });

  it('forgives a misspelt question word', async () => {
    expect(quotes(await ask('When does parentel leeve start for the other parent?')).join(' ')).toContain('The other parent can take six weeks');
  });
});

describe('the not-found threshold', () => {
  it('declines what the documents do not cover and offers no claim', async () => {
    const events = await ask('What is the pension contribution?');
    expect(events.map((e) => e.type)).toEqual(['retrieval', 'not-found', 'done']);
  });

  it('declines a question with no content words, and an empty library', async () => {
    expect((await ask('what is it?')).some((e) => e.type === 'not-found')).toBe(true);
    const empty = await Library.build([]);
    expect((await collect(new ExtractiveAnswerer().answer('leave', empty))).map((e) => e.type)).toEqual(['retrieval', 'not-found', 'done']);
  });

  it('switches exactly at the threshold', async () => {
    const question = 'How often are laptops replaced?';
    const strength = strengthOf(await ask(question));
    expect(strength).toBeGreaterThan(0);
    expect(strength).toBeLessThan(1);
    expect((await ask(question, strength)).some((e) => e.type === 'not-found')).toBe(false);
    expect((await ask(question, strength + 1e-9)).some((e) => e.type === 'not-found')).toBe(true);
  });

  it('is calibrated by balanced accuracy, taking the middle of the winning range', () => {
    const point = (strength: number, answerable: boolean) => ({ strength, q: { id: '', split: '', question: '', doc: answerable ? 'd' : null, quote: null } });
    const { threshold, accuracy } = calibrate([point(0.1, false), point(0.3, false), point(0.7, true), point(0.9, true)]);
    expect(accuracy).toBe(1);
    expect(threshold).toBeCloseTo(0.5, 1);
  });
});

describe('quality floor', () => {
  // Floors sit a little under the current results, so a change that hurts search fails here.
  it('keeps retrieval and answers near the published numbers', async () => {
    const { fused } = await evaluateRetrieval(library, QUESTIONS);
    expect(fused.recall5).toBeGreaterThan(0.93);
    expect(fused.mrr).toBeGreaterThan(0.88);
    const answers = await evaluateAnswers(library, QUESTIONS, NOT_FOUND_THRESHOLD);
    expect(answers.cited / answers.answerable).toBeGreaterThan(0.74);
    expect(answers.declined / answers.unanswerable).toBeGreaterThan(0.8);
  });
});

describe('library', () => {
  it('accepts another embedding provider', async () => {
    const seen: string[][] = [];
    const provider: EmbeddingProvider = {
      kind: 'test vectors',
      fit: () => {},
      embed: async (texts) => {
        seen.push(texts);
        return texts.map((t) => Float32Array.of(t.includes('zebra') || t.includes('stripes') ? 1 : 0, t.includes('zebra') || t.includes('stripes') ? 0 : 1));
      },
    };
    const custom = await Library.build([doc('A zebra stands here.', { id: 'z' }), doc('A boat floats.', { id: 'b' })], provider);
    const [top] = await custom.search('stripes');
    expect(top).toMatchObject({ bm25Rank: null, vectorRank: 1, fusedRank: 1 });
    expect(top!.passage.docId).toBe('z');
    expect(seen).toHaveLength(2);
  });

  it('refuses to cite outside a passage', () => {
    const passage = library.passages[0]!;
    expect(() => library.cite(passage, { start: passage.start - 1, end: passage.end })).toThrow(RangeError);
    expect(() => library.cite(passage, { start: passage.start, end: passage.start })).toThrow(RangeError);
  });
});
