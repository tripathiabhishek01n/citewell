// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import type { AnswerState } from './answer-state.ts';

interface Props {
  answer: AnswerState;
  selected: number | null;
  onSelect: (number: number) => void;
  onWhy: () => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function AnswerView({ answer, selected, onSelect, onWhy }: Props) {
  const { status, claims, citations, closest } = answer;
  const written = answer.mode === 'generative';
  const documents = new Set(citations.map((c) => c.docId)).size;

  return (
    <section className="answer" aria-labelledby="answer-title" aria-busy={status === 'working'}>
      <h2 id="answer-title" className="sr-only">
        Answer
      </h2>

      {status === 'working' && claims.length === 0 && <p className="quiet">Reading the documents…</p>}

      {claims.length > 0 && !written && (
        <ol className="quotes">
          {claims.map((claim, i) => {
            // The text arrives one event before its citation, so a render can fall between the two.
            const ref = claim.refs[0];
            const citation = ref === undefined ? undefined : citations[ref - 1];
            if (ref === undefined || !citation) return null;
            return (
              <li key={i}>
                <button type="button" data-ref={ref} aria-pressed={selected === ref} onClick={() => onSelect(ref)}>
                  <span className="ref">{ref}</span>
                  <span>
                    <span className="quote">{claim.text}</span>
                    <span className="origin">{[...new Set([citation.docName, ...citation.headings])].join(', ')}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {claims.length > 0 && written && (
        <p className="prose">
          {claims.map((claim, i) => (
            <span key={i}>
              {claim.text}
              {claim.refs.map((ref) => (
                <button
                  key={ref}
                  type="button"
                  className="ref"
                  data-ref={ref}
                  aria-pressed={selected === ref}
                  aria-label={`Source ${ref}: ${citations[ref - 1]!.docName}`}
                  onClick={() => onSelect(ref)}
                >
                  {ref}
                </button>
              ))}
            </span>
          ))}
        </p>
      )}

      {status === 'not-found' && (
        <div className="not-found">
          <p className="verdict">Not found in these documents.</p>
          {closest ? (
            <p>
              The nearest sentence is in {closest.docName}, but it matches too little of the question to count as an answer:{" "}
              <q>{closest.quote.replace(/[*_`]/g, '').replace(/\s+/g, ' ')}</q>
            </p>
          ) : (
            <p>No sentence shares a meaningful word with the question.</p>
          )}
        </div>
      )}

      {status === 'failed' && (
        <p className="failure" role="alert">
          {answer.error}
        </p>
      )}
      {answer.truncated && <p className="quiet">The answer was cut off because it reached its length limit.</p>}
      {answer.rejected.length > 0 && (
        <p className="quiet">
          {plural(answer.rejected.length, 'citation')} left out: {answer.rejected[0]}.
        </p>
      )}
      {status === 'answered' && written && citations.length === 0 && <p className="quiet">No part of this answer has a verified source.</p>}

      {status !== 'working' && status !== 'failed' && (
        <p className="tally" aria-live="polite">
          {status === 'answered' && `${plural(citations.length, 'sentence')} cited from ${plural(documents, 'document')}. `}
          <button type="button" className="link" onClick={onWhy}>
            Why these results
          </button>
        </p>
      )}
    </section>
  );
}
