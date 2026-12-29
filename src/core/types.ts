// Copyright (c) 2026 Abhishek Tripathi. MIT License.
/** Offsets are UTF-16 code units into the untouched source text: `source.slice(start, end)`. */
export interface Span {
  start: number;
  end: number;
}

export type DocFormat = 'markdown' | 'text';

export interface SourceDoc {
  id: string;
  name: string;
  format: DocFormat;
  text: string;
  sample?: boolean;
}

export interface Sentence extends Span {
  /** Readable text: markup removed and whitespace collapsed. Never used as a citation. */
  text: string;
  /** Text that gives this sentence its meaning, such as a list's lead-in or a table's header row. */
  context: string;
}

export interface Passage extends Span {
  id: string;
  docId: string;
  docName: string;
  headings: string[];
  sentences: Sentence[];
  text: string;
}

export interface Citation extends Span {
  docId: string;
  docName: string;
  passageId: string;
  headings: string[];
  /** Always identical to `source.slice(start, end)`. */
  quote: string;
}

export interface RankedPassage {
  passage: Passage;
  bm25Rank: number | null;
  bm25Score: number;
  vectorRank: number | null;
  vectorScore: number;
  fusedRank: number;
  fusedScore: number;
  /** Position after the diversity step, or null when it was not passed on to the answer. */
  pickedRank: number | null;
}

/** What every answerer emits, in the browser and over the wire. */
export type AnswerEvent =
  | { type: 'retrieval'; ranked: RankedPassage[]; strength: number; threshold: number; vectorKind: string }
  | { type: 'text'; claim: number; text: string }
  | { type: 'citation'; claim: number; citation: Citation }
  | { type: 'rejected-citation'; claim: number; reason: string }
  | { type: 'not-found'; closest: Citation | null }
  | { type: 'error'; message: string }
  | { type: 'done'; model: string | null; truncated: boolean };

export type AnswerMode = 'extractive' | 'generative';
