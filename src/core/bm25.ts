// Copyright (c) 2026 Abhishek Tripathi. MIT License.
export interface Scored {
  index: number;
  score: number;
}

export interface Bm25Options {
  k1?: number;
  b?: number;
}

/** Inverted index with Okapi BM25 scoring, using the non-negative idf ln(1 + (N - df + 0.5) / (df + 0.5)). */
export class Bm25Index {
  readonly size: number;
  readonly averageLength: number;
  private readonly postings = new Map<string, { index: number; tf: number }[]>();
  private readonly lengths: number[];
  private readonly k1: number;
  private readonly b: number;

  constructor(docs: string[][], options: Bm25Options = {}) {
    this.k1 = options.k1 ?? 1.2;
    this.b = options.b ?? 0.75;
    this.size = docs.length;
    this.lengths = docs.map((d) => d.length);
    this.averageLength = docs.length ? this.lengths.reduce((a, n) => a + n, 0) / docs.length : 0;
    docs.forEach((doc, index) => {
      const counts = new Map<string, number>();
      for (const term of doc) counts.set(term, (counts.get(term) ?? 0) + 1);
      for (const [term, tf] of counts) {
        const list = this.postings.get(term);
        if (list) list.push({ index, tf });
        else this.postings.set(term, [{ index, tf }]);
      }
    });
  }

  has(term: string): boolean {
    return this.postings.has(term);
  }

  vocabulary(): IterableIterator<string> {
    return this.postings.keys();
  }

  /** An unseen term gets the largest idf, which is what "nothing here mentions it" should mean. */
  idf(term: string): number {
    const df = this.postings.get(term)?.length ?? 0;
    return Math.log(1 + (this.size - df + 0.5) / (df + 0.5));
  }

  search(query: string[]): Scored[] {
    const scores = new Map<number, number>();
    for (const term of new Set(query)) {
      const idf = this.idf(term);
      for (const { index, tf } of this.postings.get(term) ?? []) {
        const norm = this.k1 * (1 - this.b + (this.b * this.lengths[index]!) / this.averageLength);
        scores.set(index, (scores.get(index) ?? 0) + (idf * tf * (this.k1 + 1)) / (tf + norm));
      }
    }
    return [...scores]
      .map(([index, score]) => ({ index, score }))
      .sort((a, b) => b.score - a.score || a.index - b.index);
  }
}
