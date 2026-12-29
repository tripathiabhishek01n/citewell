// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { seededRandom } from './random.ts';
import { terms, trigrams } from './tokenize.ts';

/**
 * Anything that turns text into vectors. `LsaEmbedder` below is the built-in one. To plug in a
 * neural model, implement this interface and pass it to `Library.build`.
 */
export interface EmbeddingProvider {
  /** Shown to the reader, so it must describe the method honestly. */
  readonly kind: string;
  /** Called once with every passage before any call to `embed`. Pre-trained models can ignore it. */
  fit(texts: string[]): void | Promise<void>;
  /** Returns one unit-length vector per text, or a zero vector when nothing is known about it. */
  embed(texts: string[]): Float32Array[] | Promise<Float32Array[]>;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
  return dot;
}

function normalise(vector: Float32Array): Float32Array {
  const length = Math.sqrt(cosine(vector, vector));
  if (length < 1e-9) return vector.fill(0);
  for (let i = 0; i < vector.length; i++) vector[i]! /= length;
  return vector;
}

type Sparse = { feature: number; weight: number }[];

export interface LsaOptions {
  dimensions?: number;
  iterations?: number;
  maxFeatures?: number;
}

/**
 * Latent semantic analysis over TF-IDF. This is word statistics, not a neural embedding: it knows
 * which words turn up together in these documents and nothing about language in general.
 *
 * Features are stemmed words plus character trigrams, so a misspelt word still lands near its
 * neighbours. The latent space is the span of the top left singular vectors of the feature by
 * passage matrix, found by subspace iteration. Cosine similarity does not change when a basis is
 * rotated, so any orthonormal basis of that span will do and no eigen-decomposition is needed.
 */
export class LsaEmbedder implements EmbeddingProvider {
  readonly kind = 'LSA over TF-IDF (word statistics, not a neural model)';
  private readonly maxDimensions: number;
  private readonly iterations: number;
  private readonly maxFeatures: number;
  private dimensions = 0;
  private features = new Map<string, number>();
  private idf = new Float64Array(0);
  /** Column-major orthonormal basis: basis[d][feature]. */
  private basis: Float64Array[] = [];

  constructor(options: LsaOptions = {}) {
    this.maxDimensions = options.dimensions ?? 64;
    this.iterations = options.iterations ?? 6;
    this.maxFeatures = options.maxFeatures ?? 20_000;
  }

  fit(texts: string[]): void {
    const df = new Map<string, number>();
    for (const text of texts) {
      for (const feature of this.count(text).keys()) df.set(feature, (df.get(feature) ?? 0) + 1);
    }
    const kept = [...df].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, this.maxFeatures);
    this.features = new Map(kept.map(([feature], i) => [feature, i]));
    this.idf = Float64Array.from(kept, ([, n]) => Math.log((1 + texts.length) / (1 + n)) + 1);

    const matrix = texts.map((text) => this.weigh(text));
    this.dimensions = Math.min(this.maxDimensions, texts.length, kept.length);
    const random = seededRandom(7);
    this.basis = Array.from({ length: this.dimensions }, () =>
      Float64Array.from({ length: kept.length }, () => random() - 0.5),
    );
    orthonormalise(this.basis);
    for (let i = 0; i < this.iterations; i++) {
      this.basis = this.basis.map((column) => {
        const next = new Float64Array(kept.length);
        for (const row of matrix) {
          let dot = 0;
          for (const { feature, weight } of row) dot += weight * column[feature]!;
          for (const { feature, weight } of row) next[feature]! += weight * dot;
        }
        return next;
      });
      orthonormalise(this.basis);
    }
  }

  embed(texts: string[]): Float32Array[] {
    return texts.map((text) => {
      const row = this.weigh(text);
      const vector = new Float32Array(this.dimensions);
      for (let d = 0; d < this.dimensions; d++) {
        const column = this.basis[d]!;
        let dot = 0;
        for (const { feature, weight } of row) dot += weight * column[feature]!;
        vector[d] = dot;
      }
      return normalise(vector);
    });
  }

  private count(text: string): Map<string, number> {
    const counts = new Map<string, number>();
    const add = (key: string, by: number) => counts.set(key, (counts.get(key) ?? 0) + by);
    for (const term of terms(text)) {
      add(term, 1);
      const grams = trigrams(term);
      // The trigrams of one word share a single word's worth of weight.
      for (const gram of grams) add(`#${gram}`, 1 / grams.length);
    }
    return counts;
  }

  private weigh(text: string): Sparse {
    const row: Sparse = [];
    let sum = 0;
    for (const [key, tf] of this.count(text)) {
      const feature = this.features.get(key);
      if (feature === undefined) continue;
      const weight = Math.log1p(tf) * this.idf[feature]!;
      row.push({ feature, weight });
      sum += weight * weight;
    }
    const length = Math.sqrt(sum) || 1;
    for (const entry of row) entry.weight /= length;
    return row;
  }
}

/** Modified Gram-Schmidt, in place. A column that depends on earlier ones becomes zero. */
function orthonormalise(columns: Float64Array[]): void {
  columns.forEach((column, i) => {
    let before = 0;
    for (const x of column) before += x * x;
    for (let j = 0; j < i; j++) {
      const other = columns[j]!;
      let dot = 0;
      for (let k = 0; k < column.length; k++) dot += column[k]! * other[k]!;
      for (let k = 0; k < column.length; k++) column[k]! -= dot * other[k]!;
    }
    let after = 0;
    for (const x of column) after += x * x;
    const scale = after > 1e-18 * Math.max(before, 1e-300) && after > 0 ? 1 / Math.sqrt(after) : 0;
    for (let k = 0; k < column.length; k++) column[k]! *= scale;
  });
}
