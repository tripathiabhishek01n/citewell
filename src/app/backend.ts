// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import manifest from '../../samples/manifest.json';
import { ExtractiveAnswerer } from '../core/extractive.ts';
import { Library } from '../core/library.ts';
import type { NewDocument } from '../core/limits.ts';
import type { AnswerEvent, AnswerMode, SourceDoc } from '../core/types.ts';

/** The app talks to this and does not know whether the work happens in the tab or on a server. */
export interface Backend {
  readonly kind: 'browser' | 'server';
  readonly modes: AnswerMode[];
  list(): Promise<SourceDoc[]>;
  add(doc: NewDocument): Promise<SourceDoc>;
  remove(id: string): Promise<void>;
  answer(question: string, mode: AnswerMode, signal: AbortSignal): AsyncIterable<AnswerEvent>;
}

const SAMPLE_TEXT = import.meta.glob<string>('../../samples/*.{md,txt}', { query: '?raw', import: 'default', eager: true });

/** Everything in memory: documents added here are gone when the tab closes and are never sent anywhere. */
export class BrowserBackend implements Backend {
  readonly kind = 'browser';
  readonly modes: AnswerMode[] = ['extractive'];
  private readonly answerer = new ExtractiveAnswerer();
  private library: Promise<Library> | null = null;
  private docs: SourceDoc[] = manifest.map(({ id, name, file }) => ({
    id,
    name,
    format: file.endsWith('.md') ? 'markdown' : 'text',
    text: SAMPLE_TEXT[`../../samples/${file}`] ?? '',
    sample: true,
  }));

  async list(): Promise<SourceDoc[]> {
    return [...this.docs];
  }

  async add(input: NewDocument): Promise<SourceDoc> {
    const doc: SourceDoc = { id: crypto.randomUUID(), sample: false, ...input };
    this.docs = [...this.docs, doc];
    this.library = null;
    return doc;
  }

  async remove(id: string): Promise<void> {
    this.docs = this.docs.filter((d) => d.id !== id);
    this.library = null;
  }

  async *answer(question: string): AsyncGenerator<AnswerEvent> {
    this.library ??= Library.build(this.docs);
    yield* this.answerer.answer(question, await this.library);
  }
}

async function check(res: Response): Promise<Response> {
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new Error(body?.error ?? `The server answered with status ${res.status}.`);
}

export class ServerBackend implements Backend {
  readonly kind = 'server';
  readonly modes: AnswerMode[];

  constructor(modes: AnswerMode[]) {
    this.modes = modes;
  }

  async list(): Promise<SourceDoc[]> {
    return (await check(await fetch('/api/documents'))).json() as Promise<SourceDoc[]>;
  }

  async add(doc: NewDocument): Promise<SourceDoc> {
    return (await check(await this.post('/api/documents', doc))).json() as Promise<SourceDoc>;
  }

  async remove(id: string): Promise<void> {
    await check(await fetch(`/api/documents/${id}`, { method: 'DELETE' }));
  }

  async *answer(question: string, mode: AnswerMode, signal: AbortSignal): AsyncGenerator<AnswerEvent> {
    const res = await check(await this.post('/api/answers', { question, mode }, signal));
    if (!res.body) return;
    yield* readEvents(res.body);
  }

  private post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
    return fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  }
}

/** Reads `data:` lines from an event stream. Chunks may break anywhere, even inside a character. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AnswerEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (line.startsWith('data: ')) yield JSON.parse(line.slice(6)) as AnswerEvent;
    }
    if (done) return;
  }
}

export function connect(): Backend {
  const flags = document.querySelector<HTMLMetaElement>('meta[name="citewell-server"]')?.content;
  if (!flags) return new BrowserBackend();
  return new ServerBackend(flags.includes('generative') ? ['extractive', 'generative'] : ['extractive']);
}
