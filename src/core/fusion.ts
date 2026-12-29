// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import type { Scored } from './bm25.ts';

/**
 * Reciprocal rank fusion (Cormack, Clarke and Büttcher, 2009): score = sum of 1 / (k + rank).
 * It uses ranks only, so BM25 scores and cosines never have to be put on one scale.
 */
export function reciprocalRankFusion(lists: Scored[][], k = 60): Scored[] {
  const scores = new Map<number, number>();
  for (const list of lists) {
    list.forEach(({ index }, i) => scores.set(index, (scores.get(index) ?? 0) + 1 / (k + i + 1)));
  }
  return [...scores]
    .map(([index, score]) => ({ index, score }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

/**
 * Maximal marginal relevance: repeatedly takes the candidate with the best balance of relevance
 * (scaled to 0..1) against similarity to what has already been taken.
 */
export function maximalMarginalRelevance(
  candidates: Scored[],
  similarity: (a: number, b: number) => number,
  count: number,
  lambda = 0.75,
): number[] {
  const best = Math.max(...candidates.map((c) => c.score), 1e-12);
  const pool = [...candidates];
  const picked: number[] = [];
  while (picked.length < count && pool.length > 0) {
    let choice = 0;
    let choiceValue = -Infinity;
    pool.forEach((candidate, i) => {
      const overlap = picked.length ? Math.max(...picked.map((p) => similarity(candidate.index, p))) : 0;
      const value = (lambda * candidate.score) / best - (1 - lambda) * overlap;
      if (value > choiceValue) {
        choiceValue = value;
        choice = i;
      }
    });
    picked.push(pool.splice(choice, 1)[0]!.index);
  }
  return picked;
}
