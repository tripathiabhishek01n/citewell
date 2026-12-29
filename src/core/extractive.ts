// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { indexText } from './chunk.ts';
import type { Library } from './library.ts';
import { similarity, terms } from './tokenize.ts';
import type { AnswerEvent, AnswerMode, Passage, RankedPassage, Sentence } from './types.ts';

/**
 * Below this match strength the answer is "not found in these documents". The value is chosen by
 * `npm run eval` on the development half of the question set and then checked on the other half.
 */
export const NOT_FOUND_THRESHOLD = 0.47;

const MAX_CLAIMS = 3;
const FUZZY_MATCH = 0.6;

/** Where a question word was found decides how much it counts as evidence. */
const IN_SENTENCE = 1;
const IN_HEADING = 0.7;
const IN_HEADING_OPENING = 0.85; // the first sentence under a heading is usually about that heading
const IN_PASSAGE = 0.4;

export interface Answerer {
  readonly mode: AnswerMode;
  answer(question: string, library: Library, signal?: AbortSignal): AsyncIterable<AnswerEvent>;
}

export interface Evidence {
  passage: Passage;
  sentence: Sentence;
  /** Share of the question's weight this sentence accounts for, 0..1. */
  strength: number;
  terms: Set<string>;
  covered: Set<string>;
}

interface QueryTerm {
  term: string;
  weight: number;
  /** Less than 1 when the word was matched to a near spelling. */
  trust: number;
  key: string;
}

/** Question words weighted by rarity. A word the documents never use is matched to its nearest spelling, or left unmatched. */
function weighQuestion(question: string, library: Library): QueryTerm[] {
  return [...new Set(terms(question))].map((term) => {
    const weight = library.bm25.idf(term);
    if (library.bm25.has(term) || [...term].length < 5) return { term, key: term, weight, trust: 1 };
    let nearest = term;
    let best = FUZZY_MATCH;
    for (const candidate of library.bm25.vocabulary()) {
      const score = similarity(term, candidate);
      if (score > best) [nearest, best] = [candidate, score];
    }
    return { term: nearest, key: term, weight, trust: nearest === term ? 1 : 0.85 };
  });
}

export function gatherEvidence(question: string, library: Library, ranked: RankedPassage[]): Evidence[] {
  const query = weighQuestion(question, library);
  const total = query.reduce((sum, q) => sum + q.weight, 0);
  if (total === 0) return [];
  const evidence: Evidence[] = [];
  for (const { passage, pickedRank } of ranked) {
    if (pickedRank === null) continue;
    const around = new Set(terms(indexText(passage)));
    const above = new Set(terms([passage.docName, ...passage.headings].join(' ')));
    for (const [position, sentence] of passage.sentences.entries()) {
      const heading = position === 0 ? IN_HEADING_OPENING : IN_HEADING;
      const own = new Set(terms(sentence.text));
      const near = new Set([...above, ...terms(sentence.context)]);
      const covered = new Set<string>();
      let sum = 0;
      for (const { term, key, weight, trust } of query) {
        const place = own.has(term) ? IN_SENTENCE : near.has(term) ? heading : around.has(term) ? IN_PASSAGE : 0;
        if (place === IN_SENTENCE) covered.add(key);
        sum += weight * trust * place;
      }
      // A lead-in such as "We do not pay for:" is not an answer by itself.
      const strength = (sum / total) * (sentence.text.endsWith(':') ? 0.6 : 1);
      evidence.push({ passage, sentence, strength, terms: own, covered });
    }
  }
  // Sort is stable, so equal strengths keep the order the retriever preferred.
  return evidence.sort((a, b) => b.strength - a.strength);
}

function overlap(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const term of a) if (b.has(term)) shared++;
  return shared / Math.max(1, Math.min(a.size, b.size));
}

/** Takes the strongest sentence, then others that are nearly as strong and either add something new or sit beside it. */
export function selectEvidence(evidence: Evidence[]): Evidence[] {
  const lead = evidence[0];
  if (!lead) return [];
  const chosen = [lead];
  for (const candidate of evidence.slice(1)) {
    if (chosen.length === MAX_CLAIMS) break;
    const covered = new Set(chosen.flatMap((c) => [...c.covered]));
    const addsTerm = [...candidate.covered].some((t) => !covered.has(t));
    const samePassage = candidate.passage.id === lead.passage.id;
    const strongEnough = candidate.strength >= lead.strength * (samePassage ? 0.6 : addsTerm ? 0.7 : 0.9);
    const repeats = chosen.some((c) => overlap(c.terms, candidate.terms) > 0.7);
    if (strongEnough && !repeats && (addsTerm || candidate.covered.size > 0)) chosen.push(candidate);
  }
  // Lead passage first, then the others; inside a passage, in reading order.
  const order = [...new Set(chosen.map((c) => c.passage.id))];
  return chosen.sort(
    (a, b) => order.indexOf(a.passage.id) - order.indexOf(b.passage.id) || a.sentence.start - b.sentence.start,
  );
}

export class ExtractiveAnswerer implements Answerer {
  readonly mode = 'extractive';
  private readonly threshold: number;

  constructor(threshold = NOT_FOUND_THRESHOLD) {
    this.threshold = threshold;
  }

  async *answer(question: string, library: Library): AsyncGenerator<AnswerEvent> {
    const ranked = await library.search(question);
    const evidence = gatherEvidence(question, library, ranked);
    const strength = evidence[0]?.strength ?? 0;
    yield { type: 'retrieval', ranked, strength, threshold: this.threshold, vectorKind: library.embedder.kind };
    if (strength < this.threshold) {
      const near = evidence[0];
      yield { type: 'not-found', closest: near && strength > 0 ? library.cite(near.passage, near.sentence) : null };
    } else {
      for (const [claim, { passage, sentence }] of selectEvidence(evidence).entries()) {
        yield { type: 'text', claim, text: sentence.text };
        yield { type: 'citation', claim, citation: library.cite(passage, sentence) };
      }
    }
    yield { type: 'done', model: null, truncated: false };
  }
}
