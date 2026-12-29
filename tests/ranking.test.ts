// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { describe, expect, it } from 'vitest';
import { Bm25Index } from '../src/core/bm25.ts';
import { cosine, LsaEmbedder } from '../src/core/embedding.ts';
import { maximalMarginalRelevance, reciprocalRankFusion } from '../src/core/fusion.ts';
import { stem, terms } from '../src/core/tokenize.ts';

describe('BM25', () => {
  // N = 3, lengths 3, 2, 4, average 3. k1 = 1.2, b = 0.75.
  const index = new Bm25Index([
    ['cat', 'sat', 'mat'],
    ['cat', 'cat'],
    ['dog', 'sat', 'log', 'fog'],
  ]);

  it('matches scores worked out by hand', () => {
    // idf(cat) = ln(1 + 1.5 / 2.5) = 0.4700036292
    expect(index.idf('cat')).toBeCloseTo(0.4700036292, 9);
    // doc 0: norm = 1.2 * (0.25 + 0.75 * 3/3) = 1.2, so tf part = 2.2 / 2.2 = 1
    // doc 1: norm = 1.2 * (0.25 + 0.75 * 2/3) = 0.9, so tf part = 4.4 / 2.9 = 1.5172413793
    const result = index.search(['cat']);
    expect(result.map((r) => r.index)).toEqual([1, 0]);
    expect(result[0]!.score).toBeCloseTo(0.4700036292 * 1.5172413793, 9);
    expect(result[1]!.score).toBeCloseTo(0.4700036292, 9);
  });

  it('adds up terms and penalises long documents', () => {
    // idf(dog) = ln(1 + 2.5 / 1.5) = 0.9808292530; doc 2 norm = 1.2 * (0.25 + 1) = 1.5, tf part = 2.2 / 2.5 = 0.88
    const result = index.search(['dog', 'sat']);
    expect(result[0]).toEqual({ index: 2, score: expect.closeTo((0.980829253 + 0.4700036292) * 0.88, 9) });
    expect(result[1]).toEqual({ index: 0, score: expect.closeTo(0.4700036292, 9) });
  });

  it('counts a repeated query term once and ignores unknown terms', () => {
    expect(index.search(['cat', 'cat', 'whale'])).toEqual(index.search(['cat']));
    expect(index.search(['whale'])).toEqual([]);
    expect(new Bm25Index([]).search(['cat'])).toEqual([]);
  });
});

describe('fusion', () => {
  const list = (...ids: number[]) => ids.map((index, i) => ({ index, score: 100 - i }));

  it('sums reciprocal ranks', () => {
    const fused = reciprocalRankFusion([list(1, 2, 3), list(3, 1)]);
    expect(fused.map((f) => f.index)).toEqual([1, 3, 2]);
    expect(fused[0]!.score).toBeCloseTo(1 / 61 + 1 / 62, 12);
    expect(fused[1]!.score).toBeCloseTo(1 / 63 + 1 / 61, 12);
    expect(fused[2]!.score).toBeCloseTo(1 / 62, 12);
  });

  it('depends on ranks, not on the size of scores', () => {
    const big = list(4, 5).map((s) => ({ ...s, score: s.score * 1e6 }));
    expect(reciprocalRankFusion([big, list(5)])).toEqual(reciprocalRankFusion([list(4, 5), list(5)]));
  });

  it('prefers a different passage over a near copy', () => {
    const candidates = [{ index: 0, score: 1 }, { index: 1, score: 0.98 }, { index: 2, score: 0.8 }];
    const same = (a: number, b: number) => (a + b === 1 ? 0.99 : 0);
    expect(maximalMarginalRelevance(candidates, same, 2)).toEqual([0, 2]);
    expect(maximalMarginalRelevance(candidates, same, 2, 1)).toEqual([0, 1]);
    expect(maximalMarginalRelevance(candidates, same, 9)).toHaveLength(3);
    expect(maximalMarginalRelevance([], same, 3)).toEqual([]);
  });
});

describe('LSA vectors', () => {
  const texts = ['ferry tickets and refunds', 'refund a ticket', 'password length rules', 'strong password and sign in', 'crew rota'];
  const fitted = () => {
    const embedder = new LsaEmbedder({ dimensions: 4 });
    embedder.fit(texts);
    return embedder;
  };

  it('is deterministic and unit length', () => {
    const a = fitted().embed(texts);
    expect(fitted().embed(texts)).toEqual(a);
    for (const v of a) expect(cosine(v, v)).toBeCloseTo(1, 5);
  });

  it('keeps related texts closer than unrelated ones, and forgives a typo', () => {
    const [query, typo, ...docs] = fitted().embed(['ticket refund', 'pasword', ...texts]);
    expect(cosine(query!, docs[1]!)).toBeGreaterThan(cosine(query!, docs[2]!) + 0.3);
    expect(cosine(typo!, docs[2]!)).toBeGreaterThan(cosine(typo!, docs[0]!) + 0.3);
  });

  it('returns a zero vector for text it knows nothing about', () => {
    const [nothing] = fitted().embed(['日本']);
    expect(cosine(nothing!, nothing!)).toBe(0);
  });

  it('copes with one text and with duplicates', () => {
    for (const set of [['only one'], ['same text', 'same text', 'same text']]) {
      const embedder = new LsaEmbedder();
      embedder.fit(set);
      for (const v of embedder.embed(set)) expect(cosine(v, v)).toBeCloseTo(1, 5);
    }
  });
});

describe('terms', () => {
  it('maps word forms together', () => {
    for (const [a, b] of [['expires', 'expire'], ['policies', 'policy'], ['swapping', 'swap'], ['taxis', 'taxi'], ['approved', 'approves'], ['reimbursement', 'reimburse']]) {
      expect(stem(a!), `${a} and ${b}`).toBe(stem(b!));
    }
  });

  it('keeps numbers whole and Hindi vowel signs attached', () => {
    expect(terms('Pay ₹40,000 by 11:00')).toEqual(['pay', '40000', '11:00']);
    expect(terms('परिवीक्षा की अवधि')).toEqual(['परिवीक्षा', 'अवधि']);
  });
});
