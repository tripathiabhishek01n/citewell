// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { useState } from 'react';
import type { RankedPassage } from '../core/types.ts';
import type { AnswerState } from './answer-state.ts';

const SHOWN = 8;
const ROW = 30;
const TOP = 34;
const COLUMNS = [36, 180, 324];
const BELOW = SHOWN + 1;

const place = (rank: number | null) => (rank === null || rank > SHOWN ? BELOW : rank);
const y = (rank: number | null) => TOP + (place(rank) - 1) * ROW + ROW / 2;
const showRank = (rank: number | null) => (rank === null ? 'none' : String(rank));

interface Props {
  answer: AnswerState;
  onOpen: (docId: string) => void;
}

export function Ranking({ answer, onOpen }: Props) {
  const [focus, setFocus] = useState<string | null>(null);
  const rows = answer.ranked.slice(0, SHOWN);
  const used = new Set(answer.citations.map((c) => c.passageId));
  const { strength, threshold } = answer;
  const active = focus ?? rows.find((r) => used.has(r.passage.id))?.passage.id ?? rows[0]?.passage.id;

  if (rows.length === 0) {
    return (
      <div className="why">
        <h2>Why these results</h2>
        <p>No passage shares anything with this question, so there is nothing to rank.</p>
      </div>
    );
  }

  return (
    <div className="why" tabIndex={0} role="region" aria-label="Why these results">
      <h2>Why these results</h2>
      <p>
        Two searches rank every passage. BM25 rewards passages that contain the question’s rarer words. The vector search compares{' '}
        {answer.vectorKind || 'word statistics'}. Fusion adds 1 / (60 + rank) from each list, so a passage both searches like rises to the top.
      </p>

      <div className="strength">
        <p id="strength-text">
          Match strength <strong>{strength.toFixed(2)}</strong>. Below {threshold.toFixed(2)}, quoted answers become “not found”.
        </p>
        <div className="meter" aria-hidden="true">
          <span className="meter-fill" style={{ width: `${Math.min(1, strength) * 100}%` }} />
          <span className="meter-mark" style={{ insetInlineStart: `${threshold * 100}%` }} />
        </div>
      </div>

      <svg className="slopes" viewBox={`0 0 360 ${TOP + BELOW * ROW}`} aria-hidden="true">
        {['BM25', 'Vector', 'Fused'].map((name, i) => (
          <text key={name} x={COLUMNS[i]} y={16} textAnchor="middle" className="axis">
            {name}
          </text>
        ))}
        {[...rows].sort((a, b) => Number(a.passage.id === active) - Number(b.passage.id === active)).map((r) => (
          <Slope key={r.passage.id} row={r} active={r.passage.id === active} />
        ))}
        <text x={COLUMNS[2]! - 20} y={y(null) + 5} textAnchor="end" className="axis below">
          lower or none
        </text>
      </svg>

      <div className="table">
        <table>
          <thead>
            <tr>
              <th scope="col">Passage</th>
              <th scope="col" className="number">BM25</th>
              <th scope="col" className="number">Vector</th>
              <th scope="col" className="number">Fused</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const { passage } = r;
              const title = [...new Set([passage.docName, passage.headings.at(-1) ?? ''])].filter(Boolean).join(', ');
              return (
                <tr key={passage.id} data-active={passage.id === active || undefined} onPointerEnter={() => setFocus(passage.id)}>
                  <th scope="row">
                    <button type="button" onFocus={() => setFocus(passage.id)} onClick={() => onOpen(passage.docId)}>
                      {title}
                    </button>
                    <span className="snippet">{passage.text}</span>
                    {used.has(passage.id) && <span className="used">Cited in the answer</span>}
                  </th>
                  <td className="number" data-label="BM25">
                    {showRank(r.bm25Rank)}
                    {r.bm25Rank !== null && <small>{r.bm25Score.toFixed(2)}</small>}
                  </td>
                  <td className="number" data-label="Vector">
                    {showRank(r.vectorRank)}
                    {r.vectorRank !== null && <small>{r.vectorScore.toFixed(2)}</small>}
                  </td>
                  <td className="number" data-label="Fused">
                    <strong>{r.fusedRank}</strong>
                    <small>{r.fusedScore.toFixed(4)}</small>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="footnote">Small figures are raw scores: BM25, cosine similarity, and the fused sum. The answer reads the top passages after near-duplicates are thinned out.</p>
    </div>
  );
}

function Slope({ row, active }: { row: RankedPassage; active: boolean }) {
  const points = [row.bm25Rank, row.vectorRank, row.fusedRank].map((rank, i) => ({ x: COLUMNS[i]!, y: y(rank), rank }));
  return (
    <g className={active ? 'slope active' : 'slope'}>
      <polyline points={points.map((p) => `${p.x},${p.y}`).join(' ')} />
      {points.map((p) => (
        <g key={p.x}>
          <circle cx={p.x} cy={p.y} r={12} />
          <text x={p.x} y={p.y + 5} textAnchor="middle">
            {p.rank ?? '–'}
          </text>
        </g>
      ))}
    </g>
  );
}
