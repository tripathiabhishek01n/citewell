// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { Bm25Index, type Scored } from './bm25.ts';
import { chunk, indexText } from './chunk.ts';
import { cosine, LsaEmbedder, type EmbeddingProvider } from './embedding.ts';
import { maximalMarginalRelevance, reciprocalRankFusion } from './fusion.ts';
import { terms } from './tokenize.ts';
import type { Citation, Passage, RankedPassage, SourceDoc, Span } from './types.ts';

const CANDIDATES = 20;
const MIN_COSINE = 0.02;

export interface SearchLists {
  bm25: Scored[];
  vector: Scored[];
  fused: Scored[];
}

/** An immutable, searchable set of documents. Build a new one when a document is added or removed. */
export class Library {
  readonly docs: ReadonlyMap<string, SourceDoc>;
  readonly passages: readonly Passage[];
  readonly bm25: Bm25Index;
  readonly embedder: EmbeddingProvider;
  private readonly vectors: Float32Array[];

  private constructor(docs: SourceDoc[], passages: Passage[], bm25: Bm25Index, embedder: EmbeddingProvider, vectors: Float32Array[]) {
    this.docs = new Map(docs.map((d) => [d.id, d]));
    this.passages = passages;
    this.bm25 = bm25;
    this.embedder = embedder;
    this.vectors = vectors;
  }

  static async build(docs: SourceDoc[], embedder: EmbeddingProvider = new LsaEmbedder()): Promise<Library> {
    const passages = docs.flatMap(chunk);
    const texts = passages.map(indexText);
    await embedder.fit(texts);
    const vectors = await embedder.embed(texts);
    return new Library(docs, passages, new Bm25Index(texts.map(terms)), embedder, vectors);
  }

  /** The three rankings, as indexes into `passages`. */
  async lists(question: string): Promise<SearchLists> {
    const bm25 = this.bm25.search(terms(question));
    const [query] = await this.embedder.embed([question]);
    const vector = this.vectors
      .map((v, index) => ({ index, score: query ? cosine(query, v) : 0 }))
      .filter((s) => s.score > MIN_COSINE)
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const fused = reciprocalRankFusion([bm25.slice(0, CANDIDATES), vector.slice(0, CANDIDATES)]);
    return { bm25, vector, fused };
  }

  async search(question: string, count = 6): Promise<RankedPassage[]> {
    const { bm25, vector, fused } = await this.lists(question);
    const top = fused.slice(0, CANDIDATES);
    const picked = maximalMarginalRelevance(top, (a, b) => cosine(this.vectors[a]!, this.vectors[b]!), count);
    const bm25At = new Map(bm25.map((s, i) => [s.index, { rank: i + 1, score: s.score }]));
    const vectorAt = new Map(vector.map((s, i) => [s.index, { rank: i + 1, score: s.score }]));
    return top.map(({ index, score }, i) => ({
      passage: this.passages[index]!,
      bm25Rank: bm25At.get(index)?.rank ?? null,
      bm25Score: bm25At.get(index)?.score ?? 0,
      vectorRank: vectorAt.get(index)?.rank ?? null,
      vectorScore: vectorAt.get(index)?.score ?? 0,
      fusedRank: i + 1,
      fusedScore: score,
      pickedRank: picked.includes(index) ? picked.indexOf(index) + 1 : null,
    }));
  }

  /** The only place a citation is made, so its quote is always read from the source itself. */
  cite(passage: Passage, { start, end }: Span): Citation {
    const doc = this.docs.get(passage.docId);
    if (!doc) throw new Error(`Unknown document ${passage.docId}`);
    if (start < passage.start || end > passage.end || start >= end) {
      throw new RangeError(`Span ${start}-${end} is outside passage ${passage.id}`);
    }
    return {
      docId: doc.id,
      docName: doc.name,
      passageId: passage.id,
      headings: passage.headings,
      start,
      end,
      quote: doc.text.slice(start, end),
    };
  }
}

/** Passages in the order the diversity step chose them. */
export function pickedPassages(ranked: RankedPassage[]): Passage[] {
  return ranked
    .filter((r) => r.pickedRank !== null)
    .sort((a, b) => a.pickedRank! - b.pickedRank!)
    .map((r) => r.passage);
}
