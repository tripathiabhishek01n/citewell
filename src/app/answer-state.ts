// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import type { AnswerEvent, AnswerMode, Citation, RankedPassage } from '../core/types.ts';

export interface Claim {
  text: string;
  /** Reference numbers, as shown to the reader. */
  refs: number[];
}

export interface AnswerState {
  question: string;
  mode: AnswerMode;
  status: 'working' | 'answered' | 'not-found' | 'failed';
  claims: Claim[];
  /** Reference n is `citations[n - 1]`. A sentence cited twice keeps one number. */
  citations: Citation[];
  rejected: string[];
  closest: Citation | null;
  ranked: RankedPassage[];
  strength: number;
  threshold: number;
  vectorKind: string;
  model: string | null;
  truncated: boolean;
  error: string;
}

export const begin = (question: string, mode: AnswerMode = 'extractive'): AnswerState => ({
  question,
  mode,
  status: 'working',
  claims: [],
  citations: [],
  rejected: [],
  closest: null,
  ranked: [],
  strength: 0,
  threshold: 0,
  vectorKind: '',
  model: null,
  truncated: false,
  error: '',
});

function editClaim(state: AnswerState, index: number, edit: (claim: Claim) => Claim): Claim[] {
  const claims = [...state.claims];
  while (claims.length <= index) claims.push({ text: '', refs: [] });
  claims[index] = edit(claims[index]!);
  return claims;
}

export function reduce(state: AnswerState, event: AnswerEvent): AnswerState {
  switch (event.type) {
    case 'retrieval': {
      const { ranked, strength, threshold, vectorKind } = event;
      return { ...state, ranked, strength, threshold, vectorKind };
    }
    case 'text':
      return { ...state, claims: editClaim(state, event.claim, (c) => ({ ...c, text: c.text + event.text })) };
    case 'citation': {
      const { citation } = event;
      const known = state.citations.findIndex((c) => c.docId === citation.docId && c.start === citation.start && c.end === citation.end);
      const citations = known === -1 ? [...state.citations, citation] : state.citations;
      const ref = known === -1 ? citations.length : known + 1;
      return {
        ...state,
        citations,
        claims: editClaim(state, event.claim, (c) => (c.refs.includes(ref) ? c : { ...c, refs: [...c.refs, ref] })),
      };
    }
    case 'rejected-citation':
      return { ...state, rejected: [...state.rejected, event.reason] };
    case 'not-found':
      return { ...state, status: 'not-found', closest: event.closest };
    case 'error':
      return { ...state, status: 'failed', error: event.message };
    case 'done':
      return { ...state, status: state.status === 'working' ? 'answered' : state.status, model: event.model, truncated: event.truncated };
  }
}
