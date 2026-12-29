# Citewell

[![CI](https://github.com/tripathiabhishek01n/citewell/actions/workflows/ci.yml/badge.svg)](https://github.com/tripathiabhishek01n/citewell/actions/workflows/ci.yml)

Ask a question about a set of documents and see the exact sentence each part of the answer came from.

**Live demo:** https://tripathiabhishek01n.github.io/citewell/

![Citewell answering a question about leave, with a line from the answer to the highlighted sentence in the source](docs/screenshot.png)

The live demo is a static page. The search code runs in your browser, answers are quoted sentences, and any file you add stays in the tab. The server in this repository runs the same code, stores documents in SQLite, and can also write answers with Claude if you give it an API key.

## What is interesting here

- **Citations are offsets, and they are checked.** The parser never rewrites the source. It builds a mask of exactly the same length in which markup is hidden, so a position in the mask is a position in the file ([`src/core/parse.ts`](src/core/parse.ts)). Every quote is read back from the source in one place, `Library.cite` ([`src/core/library.ts`](src/core/library.ts)). Tests run this over hundreds of random documents that mix Hindi, emoji, combining marks, broken Markdown and CRLF.
- **Hybrid search written from scratch.** An inverted index with BM25 ([`bm25.ts`](src/core/bm25.ts)), latent semantic vectors found by subspace iteration ([`embedding.ts`](src/core/embedding.ts)), reciprocal rank fusion and maximal marginal relevance ([`fusion.ts`](src/core/fusion.ts)). The vectors are word statistics, not a neural embedding. They need no download, and `EmbeddingProvider` lets you plug in a real model.
- **It can say no.** Each sentence gets a match strength: the share of the question, weighted by word rarity, that it accounts for ([`extractive.ts`](src/core/extractive.ts)). Below a threshold the answer is "not found in these documents". The threshold is calibrated on half of the question set and checked on the other half.
- **Claude's citations are not taken on trust.** Each passage is sent as a list of our own sentences, so Claude can only point at whole sentences. Before a citation reaches the reader, the server checks that the pointer is in range and that the quoted text equals the text it holds. Anything else is withheld and counted ([`server/generative.ts`](server/generative.ts)).
- **One interface for both modes.** The browser and the server produce the same `AnswerEvent` stream, so the interface does not know which one it is talking to ([`src/app/backend.ts`](src/app/backend.ts)).

## How it fits together

```mermaid
flowchart LR
  D[Markdown or text] --> P[Parse with offsets]
  P --> C[Passages and sentences]
  C --> B[BM25 index]
  C --> V[LSA vectors]
  Q[Question] --> B
  Q --> V
  B --> F[Rank fusion]
  V --> F
  F --> M[Diversity step]
  M --> E[Extractive answer]
  M --> G["Claude, server only"]
  G --> K[Citation check]
  E --> A[Cited answer]
  K --> A
```

Everything up to the extractive answer is pure TypeScript in `src/core` and runs in both places. `src/app` is the React interface and `server` is a plain Node HTTP server.

## Quick start

Needs Node 24 or newer.

```sh
npm ci
npm run dev      # the browser version, http://localhost:4142/citewell/
```

To run the server with the built interface:

```sh
npm run build
npm start        # http://127.0.0.1:4141/citewell/
```

For answers written by Claude, set `ANTHROPIC_API_KEY` in the server's environment before `npm start`. The key is read only there and never reaches the browser. The default model is `claude-opus-5-6`; `CITEWELL_MODEL` changes it. That model requires 30-day data retention, so an organisation with zero data retention has to choose another. If a safety classifier declines a question, the request allows Anthropic's server-side fallback to another Claude model. Other settings are in [`.env.example`](.env.example).

| Request | Purpose |
| --- | --- |
| `GET /api/health` | Status, document count and available modes |
| `GET /api/documents` | List documents |
| `POST /api/documents` | Add one: JSON `{ name, text, format }`, or a raw `text/markdown` or `text/plain` body with `?name=` |
| `DELETE /api/documents/:id` | Remove one |
| `POST /api/answers` | `{ question, mode }`, answered as a server-sent event stream |

## Tests

```sh
npm test
npm run typecheck
npm run eval
```

The Claude tests run the real SDK with its network function replaced by a canned event stream, so they cover parsing, invalid citations, refusals and errors without a key or a paid call. No answer from the live API has been recorded or measured in this repository.

## Search quality

`npm run eval` scores 75 hand-labelled questions in [`eval/questions.json`](eval/questions.json) against the six sample documents. 57 have an answer and 18 do not. This is what it printed on a Windows x64 desktop with 16 threads:

All questions (57 answerable)

| Method | recall@1 | recall@3 | recall@5 | MRR |
| --- | --- | --- | --- | --- |
| BM25 only | 0.825 | 0.912 | 0.947 | 0.874 |
| Vector only (LSA) | 0.895 | 0.965 | 0.982 | 0.926 |
| Hybrid (RRF) | 0.895 | 0.947 | 0.982 | 0.927 |

Test half only (28 answerable)

| Method | recall@1 | recall@3 | recall@5 | MRR |
| --- | --- | --- | --- | --- |
| BM25 only | 0.821 | 0.893 | 0.929 | 0.860 |
| Vector only (LSA) | 0.893 | 0.929 | 0.964 | 0.915 |
| Hybrid (RRF) | 0.893 | 0.929 | 0.964 | 0.914 |

```text
Threshold calibrated on the development half: 0.47 (balanced accuracy 0.875)
Threshold in the code: 0.47
Answers, development half: labelled sentence cited 23/29, answered 25/29, correctly declined 8/9
Answers, test half: labelled sentence cited 22/28, answered 23/28, correctly declined 8/9

Mean search time 0.08 ms per question (Node 24.22.1, win32 x64, 16 threads)
```

The hybrid does not beat the vector side here. The two are level on recall@1 and recall@5, the vector side is ahead on recall@3, and both beat BM25. The set is small. The documents and the questions were written together, and failures in both halves were looked at during development, so the test half is not truly unseen. Read this as a regression test, not a benchmark.

## Trade-offs and limits

- **No understanding of synonyms.** "What is the minimum password length?" is declined because the document says "at least 14 characters long". Declining is the intended failure, and the interface shows the nearest sentence it has when there is one. A neural `EmbeddingProvider` would improve ranking, but match strength would still count words.
- **Extractive answers do not reason.** They quote sentences. They cannot compare amounts or combine facts.
- **A verified citation proves the quote is real, not that the claim follows from it.** The reader still has to look, which is why the source is always beside the answer.
- **Prompt injection is reduced, not solved.** Document text goes in document blocks and never in the system prompt, the prompt says it is data, the model has no tools, and output is rendered as text. A hostile document can still try to mislead a written answer.
- **The index is rebuilt when a document changes.** That suits a library of up to 50 documents of 512 KB. A larger one would need incremental updates and a vector index.
- **Stemming covers English and a little Hindi.** Other languages match on exact words and shared letter groups.
- **The server has no accounts.** Everyone who can reach it shares one library. It listens on 127.0.0.1 by default. Rate limits use the socket address, so behind a proxy all visitors count as one.
- **Markdown support is partial.** Headings, lists, tables, quotes, code and inline styles are parsed. HTML is shown as text.

The sample documents are original and describe Pellworth, a made-up company.

## Licence

MIT

## Author

Built by [Abhishek Tripathi](https://tripathiabhishek01n.github.io/).
