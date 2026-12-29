// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadSamples } from '../samples/load.ts';
import { createApp, type AppOptions } from '../server/app.ts';
import { RateLimiter } from '../server/rate-limit.ts';
import { Store } from '../server/store.ts';
import type { Answerer } from '../src/core/extractive.ts';
import type { AnswerEvent, SourceDoc } from '../src/core/types.ts';

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function serve(options: Partial<AppOptions> = {}) {
  const store = options.store ?? new Store(':memory:', loadSamples());
  const server: Server = createApp({ generative: null, ...options, store });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => {
      store.close();
      resolve();
    });
  }));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown) =>
    fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const ask = async (question: string, mode = 'extractive') => {
    const res = await post('/api/answers', { question, mode });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    return (await res.text()).trim().split('\n\n').map((line) => JSON.parse(line.replace(/^data: /, '')) as AnswerEvent);
  };
  return { base, post, ask, store };
}

describe('documents', () => {
  it('uploads, lists, answers from and deletes a document', async () => {
    const { base, post, ask } = await serve();
    const text = 'The lighthouse café opens at 07:30. नाश्ता मुफ़्त है।';
    const created = await post('/api/documents', { name: 'cafe.md', text });
    expect(created.status).toBe(201);
    const saved = (await created.json()) as SourceDoc;
    expect(saved).toMatchObject({ name: 'cafe.md', format: 'markdown', text, sample: false });

    const events = await ask('When does the lighthouse café open?');
    const citation = events.find((e) => e.type === 'citation');
    expect(citation).toMatchObject({ citation: { docId: saved.id, quote: 'The lighthouse café opens at 07:30.' } });

    expect((await fetch(`${base}/api/documents/${saved.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await fetch(`${base}/api/documents/${saved.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await ask('When does the lighthouse café open?')).some((e) => e.type === 'citation' && e.citation.docId === saved.id)).toBe(false);
  });

  it('accepts a raw Markdown body and keeps its bytes, BOM and line endings included', async () => {
    const { base } = await serve();
    const text = '\ufeff# नमस्ते\r\n\r\nपहला वाक्य। 😀 दूसरा।\r\n';
    const res = await fetch(`${base}/api/documents?name=hello`, { method: 'POST', headers: { 'content-type': 'text/markdown' }, body: text });
    expect(((await res.json()) as SourceDoc).text).toBe(text);
  });

  it('rejects bad input with a clear status', async () => {
    const { base, post } = await serve();
    const cases: [unknown, number][] = [
      [{ name: 'a.md', text: '' }, 400],
      [{ name: '', text: 'x', format: 'text' }, 400],
      [{ name: 'a.pdf', text: 'x' }, 400],
      [{ name: 'a.md', text: 'x'.repeat(600 * 1024) }, 400],
      [{ name: 'a.md', text: 'x'.repeat(1100 * 1024) }, 413],
      [{ name: 'a.md', text: 'bin\u0000ary' }, 400],
      [['not', 'an', 'object'], 400],
    ];
    for (const [body, status] of cases) expect((await post('/api/documents', body)).status).toBe(status);
    const wrongType = await fetch(`${base}/api/documents`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=b' });
    expect(wrongType.status).toBe(415);
    const notUtf8 = await fetch(`${base}/api/documents?name=x`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: Uint8Array.of(0xff, 0xfe, 0x41) });
    expect(notUtf8.status).toBe(400);
  });

  it('survives a restart and does not bring back deleted samples', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'citewell-'));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    const path = join(folder, 'test.db');
    const first = new Store(path, loadSamples());
    first.remove('leave');
    const added = first.add({ name: 'kept', text: 'Kept text.', format: 'text' });
    first.close();
    const second = new Store(path, loadSamples());
    expect(second.list().map((d) => d.id)).not.toContain('leave');
    expect(second.list().at(-1)).toEqual(added);
    second.close();
  });
});

describe('answers', () => {
  it('streams an extractive answer', async () => {
    const { ask } = await serve();
    const events = await ask('How long is an on-call shift?');
    expect(events[0]!.type).toBe('retrieval');
    expect(events.some((e) => e.type === 'citation' && e.citation.quote.startsWith('Each shift lasts one week'))).toBe(true);
  });

  it('validates the question and the mode', async () => {
    const { post } = await serve();
    expect((await post('/api/answers', { question: '  ' })).status).toBe(400);
    expect((await post('/api/answers', { question: 'x'.repeat(401) })).status).toBe(400);
    expect((await post('/api/answers', { question: 'x', mode: 'psychic' })).status).toBe(400);
    expect((await post('/api/answers', { question: 'x', mode: 'generative' })).status).toBe(409);
  });

  it('sends events as they are produced and stops the answerer when the reader leaves', async () => {
    let aborted: () => void;
    const left = new Promise<void>((resolve) => (aborted = resolve));
    const slow: Answerer = {
      mode: 'generative',
      async *answer(_question, _library, signal) {
        yield { type: 'text', claim: 0, text: 'first' };
        await new Promise<void>((resolve) => signal!.addEventListener('abort', () => resolve()));
        aborted();
      },
    };
    const { base } = await serve({ generative: slow });
    const stop = new AbortController();
    const res = await fetch(`${base}/api/answers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: 'x', mode: 'generative' }),
      signal: stop.signal,
    });
    const { value } = await res.body!.getReader().read();
    expect(new TextDecoder().decode(value)).toContain('first');
    stop.abort();
    await left;
  });

  it('reports a crash inside an answer as an event', async () => {
    const broken: Answerer = {
      mode: 'generative',
      async *answer() {
        throw new Error('internal path C:/secret');
      },
    };
    const { ask } = await serve({ generative: broken });
    const original = console.error;
    console.error = () => {};
    try {
      expect(await ask('x', 'generative')).toEqual([{ type: 'error', message: 'The answer could not be completed.' }]);
    } finally {
      console.error = original;
    }
  });
});

describe('limits and routing', () => {
  it('rate limits per client and says when to come back', async () => {
    const { base } = await serve({ requestsPerMinute: 3 });
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await fetch(`${base}/api/health`)).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
    expect(Number((await fetch(`${base}/api/health`)).headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('refills the bucket over time', () => {
    let now = 0;
    const limiter = new RateLimiter(60, () => now);
    for (let i = 0; i < 60; i++) expect(limiter.take('a')).toBe(0);
    expect(limiter.take('a')).toBe(1);
    expect(limiter.take('b')).toBe(0);
    now += 1000;
    expect(limiter.take('a')).toBe(0);
    expect(limiter.take('a')).toBe(1);
  });

  it('serves the web app with a server marker, and nothing outside its folder', async () => {
    const webRoot = mkdtempSync(join(tmpdir(), 'citewell-web-'));
    cleanups.push(() => rmSync(webRoot, { recursive: true, force: true }));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(webRoot, 'index.html'), '<html><head></head><body></body></html>');
    const { base } = await serve({ webRoot });
    const page = await fetch(`${base}/`);
    expect(page.url).toBe(`${base}/citewell/`);
    expect(await page.text()).toContain('<meta name="citewell-server" content="extractive">');
    for (const path of ['/citewell/..%2f..%2fpackage.json', '/citewell/%2e%2e%5cpackage.json', '/package.json', '/api/nope']) {
      expect((await fetch(base + path)).status).toBe(404);
    }
  });
});
