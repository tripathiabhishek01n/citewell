// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import type { Scored } from '../src/core/bm25.ts';
import { ExtractiveAnswerer, gatherEvidence, NOT_FOUND_THRESHOLD } from '../src/core/extractive.ts';
import type { Library } from '../src/core/library.ts';
import type { AnswerEvent } from '../src/core/types.ts';
import questions from './questions.json' with { type: 'json' };

export interface Question {
  id: string;
  split: string;
  question: string;
  /** Both null when the documents do not hold an answer. */
  doc: string | null;
  quote: string | null;
}

export const QUESTIONS: Question[] = questions;
export const METHODS = ['bm25', 'vector', 'fused'] as const;

export interface Metrics {
  recall1: number;
  recall3: number;
  recall5: number;
  mrr: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** The one passage that holds the hand-labelled quote. Throws if a label no longer matches the documents. */
export function relevantPassage(library: Library, q: Question): number {
  const at = library.docs.get(q.doc ?? '')?.text.indexOf(q.quote ?? '') ?? -1;
  const index = library.passages.findIndex((p) => p.docId === q.doc && p.start <= at && at < p.end);
  if (at === -1 || index === -1) throw new Error(`Label ${q.id} does not match the documents: ${q.quote}`);
  return index;
}

export function score(ranks: number[]): Metrics {
  const within = (k: number) => mean(ranks.map((r) => (r > 0 && r <= k ? 1 : 0)));
  return { recall1: within(1), recall3: within(3), recall5: within(5), mrr: mean(ranks.map((r) => (r > 0 ? 1 / r : 0))) };
}

const rankOf = (list: Scored[], index: number) => list.findIndex((s) => s.index === index) + 1;

export async function evaluateRetrieval(library: Library, set: Question[]) {
  const ranks: Record<(typeof METHODS)[number], number[]> = { bm25: [], vector: [], fused: [] };
  const rows: { q: Question; ranks: number[] }[] = [];
  for (const q of set.filter((x) => x.doc)) {
    const target = relevantPassage(library, q);
    const lists = await library.lists(q.question);
    for (const method of METHODS) ranks[method].push(rankOf(lists[method], target));
    rows.push({ q, ranks: METHODS.map((m) => ranks[m].at(-1)!) });
  }
  return { bm25: score(ranks.bm25), vector: score(ranks.vector), fused: score(ranks.fused), rows };
}

/** Match strength of every question, before any threshold is applied. */
export async function strengths(library: Library, set: Question[]) {
  const out: { q: Question; strength: number }[] = [];
  for (const q of set) {
    const evidence = gatherEvidence(q.question, library, await library.search(q.question));
    out.push({ q, strength: evidence[0]?.strength ?? 0 });
  }
  return out;
}

/** Picks the threshold with the best balanced accuracy, taking the middle of the winning range. */
export function calibrate(points: { q: Question; strength: number }[]): { threshold: number; accuracy: number } {
  const accuracyAt = (t: number) => {
    const hit = mean(points.filter((p) => p.q.doc).map((p) => (p.strength >= t ? 1 : 0)));
    const miss = mean(points.filter((p) => !p.q.doc).map((p) => (p.strength < t ? 1 : 0)));
    return (hit + miss) / 2;
  };
  const grid = Array.from({ length: 101 }, (_, i) => i / 100);
  const accuracy = Math.max(...grid.map(accuracyAt));
  const winners = grid.filter((t) => accuracyAt(t) === accuracy);
  return { threshold: winners[Math.floor(winners.length / 2)]!, accuracy };
}

/** Runs the whole extractive answerer and checks what a reader would see. */
export async function evaluateAnswers(library: Library, set: Question[], threshold = NOT_FOUND_THRESHOLD) {
  const answerer = new ExtractiveAnswerer(threshold);
  const wrong: string[] = [];
  let answered = 0;
  let cited = 0;
  let declined = 0;
  const answerable = set.filter((q) => q.doc).length;
  for (const q of set) {
    const events: AnswerEvent[] = [];
    for await (const event of answerer.answer(q.question, library)) events.push(event);
    const notFound = events.some((e) => e.type === 'not-found');
    if (!q.doc) {
      if (notFound) declined++;
      else wrong.push(`answered but should not have: ${q.question}`);
      continue;
    }
    if (!notFound) answered++;
    const at = library.docs.get(q.doc)!.text.indexOf(q.quote!);
    const hit = events.some((e) => e.type === 'citation' && e.citation.docId === q.doc && e.citation.start < at + q.quote!.length && at < e.citation.end);
    if (hit) cited++;
    else wrong.push(`${notFound ? 'declined' : 'cited another sentence'}: ${q.question}`);
  }
  return { answerable, answered, cited, unanswerable: set.length - answerable, declined, wrong };
}
