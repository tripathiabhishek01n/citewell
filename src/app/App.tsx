// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { useCallback, useEffect, useRef, useState } from 'react';
import { checkDocument, checkQuestion, formatOf, LIMITS, type NewDocument } from '../core/limits.ts';
import type { AnswerMode, SourceDoc } from '../core/types.ts';
import { AddDocument } from './AddDocument.tsx';
import { AnswerView } from './AnswerView.tsx';
import { begin, reduce, type AnswerState } from './answer-state.ts';
import type { Backend } from './backend.ts';
import { Ranking } from './Ranking.tsx';
import { Reader } from './Reader.tsx';
import { Thread } from './Thread.tsx';

const FIRST_QUESTION = 'How many unused days can I carry over, and when do they expire?';
const SUGGESTIONS = [
  'I lost my laptop. What should I do?',
  'What does on-call pay?',
  'What is the hotel limit in Mumbai?',
  'वेतन किस तारीख़ को आता है?',
  'What is the pension contribution?',
];

type Pane = 'answer' | 'source' | 'why';

export function App({ backend }: { backend: Backend }) {
  const [docs, setDocs] = useState<SourceDoc[]>([]);
  const [draft, setDraft] = useState(FIRST_QUESTION);
  const [mode, setMode] = useState<AnswerMode>('extractive');
  const [answer, setAnswer] = useState<AnswerState>(() => begin(FIRST_QUESTION));
  const [selected, setSelected] = useState<number | null>(null);
  const [docId, setDocId] = useState<string | null>(null);
  const [pane, setPane] = useState<Pane>('answer');
  const [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const running = useRef<AbortController | null>(null);

  const ask = useCallback(
    async (question: string, askMode: AnswerMode, options: { keepDocument?: boolean } = {}) => {
      const checked = checkQuestion(question);
      if (!checked.ok) return setNotice(checked.message);
      running.current?.abort();
      const run = new AbortController();
      running.current = run;
      setNotice('');
      setSelected(null);
      let state = begin(checked.value, askMode);
      setAnswer(state);
      try {
        for await (const event of backend.answer(checked.value, askMode, run.signal)) {
          if (run.signal.aborted) return;
          const hadCitation = state.citations.length > 0;
          state = reduce(state, event);
          setAnswer(state);
          if (!hadCitation && state.citations[0] && !options.keepDocument) {
            setSelected(1);
            setDocId(state.citations[0].docId);
          }
        }
        if (state.status === 'working') setAnswer({ ...state, status: 'failed', error: 'The connection closed before the answer was complete.' });
      } catch (error) {
        if (run.signal.aborted) return;
        setAnswer({ ...state, status: 'failed', error: error instanceof Error ? error.message : 'Something went wrong.' });
      }
    },
    [backend],
  );

  useEffect(() => {
    backend
      .list()
      .then((list) => {
        setDocs(list);
        setDocId((current) => current ?? list[0]?.id ?? null);
      })
      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : 'Could not load the documents.'));
    void ask(FIRST_QUESTION, 'extractive');
    return () => running.current?.abort();
  }, [backend, ask]);

  const addDocument = useCallback(
    async (input: { name: string; text: string; format: unknown }): Promise<string | null> => {
      const checked = checkDocument(input);
      if (!checked.ok) return checked.message;
      if (docs.length >= LIMITS.documents) return `The library holds at most ${LIMITS.documents} documents.`;
      try {
        const doc = await backend.add(checked.value satisfies NewDocument);
        setDocs((list) => [...list, doc]);
        setDocId(doc.id);
        setPane((p) => (p === 'answer' ? p : 'source'));
        await ask(answer.question, mode === 'generative' ? 'extractive' : mode, { keepDocument: true });
        setNotice(`Added “${doc.name}”. Ask something about it.`);
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : 'The document could not be added.';
      }
    },
    [answer.question, ask, backend, docs.length, mode],
  );

  const addFile = useCallback(
    async (file: File): Promise<string | null> => {
      const format = formatOf(file.name);
      if (!format) return 'Only .txt and .md files are supported.';
      if (file.size > LIMITS.documentBytes) return `The document is larger than ${LIMITS.documentBytes / 1024} KB.`;
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
      } catch {
        return 'This does not look like a UTF-8 text file.';
      }
      return addDocument({ name: file.name.replace(/\.[^.]+$/, ''), text, format });
    },
    [addDocument],
  );

  useEffect(() => {
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const over = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (e.relatedTarget === null) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      void addFile(file).then((problem) => {
        if (problem) setNotice(problem);
        else setAdding(false);
      });
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [addFile]);

  // Small screens show one view at a time, so a new view starts at its top. The source view scrolls itself.
  useEffect(() => {
    if (pane !== 'source') window.scrollTo({ top: 0 });
  }, [pane]);

  const removeDocument = async (doc: SourceDoc) => {
    try {
      await backend.remove(doc.id);
    } catch (error) {
      return setNotice(error instanceof Error ? error.message : 'The document could not be removed.');
    }
    const rest = docs.filter((d) => d.id !== doc.id);
    setDocs(rest);
    setDocId(rest[0]?.id ?? null);
    await ask(answer.question, 'extractive');
    setNotice(`Removed “${doc.name}”.`);
  };

  const openCitation = (number: number) => {
    const citation = answer.citations[number - 1];
    if (!citation) return;
    setSelected(number);
    setDocId(citation.docId);
    setPane('source');
  };

  const suggest = (question: string) => {
    setDraft(question);
    void ask(question, mode);
  };

  const doc = docs.find((d) => d.id === docId) ?? null;
  const side = pane === 'why' ? 'why' : 'source';

  return (
    <div className="app" data-pane={pane}>
      <main className="desk">
        <header className="masthead">
          <h1>Citewell</h1>
          <nav aria-label="Project links">
            <a href="https://github.com/tripathiabhishek01n/citewell">Source code</a>
            <a href="https://tripathiabhishek01n.github.io/">Portfolio</a>
          </nav>
        </header>

        <nav className="pane-switch" aria-label="Views">
          {(['answer', 'source', 'why'] as const).map((p) => (
            <button key={p} type="button" aria-current={pane === p ? 'page' : undefined} onClick={() => setPane(p)}>
              {{ answer: 'Answer', source: 'Source', why: 'Why' }[p]}
            </button>
          ))}
        </nav>

        <div className="desk-body">
          <form
            className="ask"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(draft, mode);
            }}
          >
            <label htmlFor="question">Ask these documents</label>
            <textarea
              id="question"
              rows={2}
              value={draft}
              maxLength={LIMITS.questionLength}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void ask(draft, mode);
              }}
            />
            <div className="ask-row">
              {backend.modes.length > 1 && (
                <fieldset className="modes">
                  <legend className="sr-only">How to answer</legend>
                  {backend.modes.map((m) => (
                    <label key={m}>
                      <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
                      {m === 'extractive' ? 'Quote sentences' : 'Write with Claude'}
                    </label>
                  ))}
                </fieldset>
              )}
              <button className="primary" type="submit">
                Ask
              </button>
            </div>
          </form>

          <p className="notice" role="status">
            {notice}
          </p>

          <AnswerView answer={answer} selected={selected} onSelect={openCitation} onWhy={() => setPane('why')} />

          <section className="suggestions" aria-labelledby="try">
            <h2 id="try">Try another question</h2>
            <ul>
              {SUGGESTIONS.filter((s) => s !== answer.question).map((s) => (
                <li key={s}>
                  <button type="button" lang={/[ऀ-ॿ]/.test(s) ? 'hi' : undefined} onClick={() => suggest(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <p className="where">
            {backend.kind === 'browser'
              ? 'This is the browser version. Search and answers run in this tab, answers are quoted sentences, and anything you add stays here until you close it. The repository also has a server that can write answers with Claude.'
              : `This page is using the Citewell server. Documents are stored in its database${backend.modes.includes('generative') ? ', and questions asked with Claude are sent to Anthropic with the matching passages' : ''}.`}
          </p>
        </div>
      </main>

      <section className="library" aria-label="Documents">
        <div className="library-bar">
          <div className="view-switch">
            <button type="button" aria-pressed={side === 'source'} onClick={() => setPane('source')}>
              Source
            </button>
            <button type="button" aria-pressed={side === 'why'} onClick={() => setPane('why')}>
              Why these results
            </button>
          </div>
          <button type="button" className="secondary" onClick={() => setAdding(true)}>
            Add a document
          </button>
        </div>
        {side === 'source' ? (
          <Reader
            docs={docs}
            doc={doc}
            citations={answer.citations}
            selected={selected}
            visible={pane !== 'answer'}
            onOpen={(id) => {
              setDocId(id);
              setSelected(null);
            }}
            onSelect={setSelected}
            onRemove={(d) => void removeDocument(d)}
            onAdd={() => setAdding(true)}
          />
        ) : (
          <Ranking
            answer={answer}
            onOpen={(id) => {
              setDocId(id);
              setSelected(null);
              setPane('source');
            }}
          />
        )}
        {dragging && <p className="drop-target">Drop a .txt or .md file to add it</p>}
      </section>

      <Thread selected={selected} />
      {adding && <AddDocument stays={backend.kind === 'browser'} onClose={() => setAdding(false)} onFile={addFile} onText={addDocument} />}
    </div>
  );
}
