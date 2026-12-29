// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { availableParallelism } from 'node:os';
import { NOT_FOUND_THRESHOLD } from '../src/core/extractive.ts';
import { Library } from '../src/core/library.ts';
import { loadSamples } from '../samples/load.ts';
import { calibrate, evaluateAnswers, evaluateRetrieval, QUESTIONS, strengths, type Metrics } from './evaluate.ts';

const verbose = process.argv.includes('--verbose');
const library = await Library.build(loadSamples());
const dev = QUESTIONS.filter((q) => q.split === 'dev');
const test = QUESTIONS.filter((q) => q.split === 'test');
const answerable = QUESTIONS.filter((q) => q.doc).length;

console.log(`${library.docs.size} documents, ${library.passages.length} passages`);
console.log(`${QUESTIONS.length} questions: ${answerable} answerable, ${QUESTIONS.length - answerable} not\n`);

const line = (name: string, m: Metrics) =>
  `| ${name} | ${[m.recall1, m.recall3, m.recall5, m.mrr].map((x) => x.toFixed(3)).join(' | ')} |`;

for (const [name, set] of [['All questions', QUESTIONS], ['Test half only', test]] as const) {
  const result = await evaluateRetrieval(library, set);
  console.log(`${name} (${result.rows.length} answerable)\n`);
  console.log('| Method | recall@1 | recall@3 | recall@5 | MRR |\n| --- | --- | --- | --- | --- |');
  console.log([line('BM25 only', result.bm25), line('Vector only (LSA)', result.vector), line('Hybrid (RRF)', result.fused)].join('\n') + '\n');
  if (verbose && set === QUESTIONS) {
    for (const { q, ranks } of result.rows) if (ranks.some((r) => r !== 1)) console.log(ranks.join('/'), q.question);
    console.log();
  }
}

const points = await strengths(library, dev);
const { threshold, accuracy } = calibrate(points);
console.log(`Threshold calibrated on the development half: ${threshold.toFixed(2)} (balanced accuracy ${accuracy.toFixed(3)})`);
console.log(`Threshold in the code: ${NOT_FOUND_THRESHOLD.toFixed(2)}`);
if (verbose) {
  for (const { q, strength } of points.sort((a, b) => a.strength - b.strength)) console.log(strength.toFixed(2), q.doc ? '+' : '-', q.question);
}
for (const [name, set] of [['development', dev], ['test', test]] as const) {
  const r = await evaluateAnswers(library, set);
  console.log(
    `Answers, ${name} half: labelled sentence cited ${r.cited}/${r.answerable}, answered ${r.answered}/${r.answerable}, correctly declined ${r.declined}/${r.unanswerable}`,
  );
  if (verbose) for (const w of r.wrong) console.log(`  ${w}`);
}

const queries = QUESTIONS.map((q) => q.question);
const started = performance.now();
for (const q of queries) await library.search(q);
const perQuery = (performance.now() - started) / queries.length;
console.log(`\nMean search time ${perQuery.toFixed(2)} ms per question (Node ${process.versions.node}, ${process.platform} ${process.arch}, ${availableParallelism()} threads)`);
