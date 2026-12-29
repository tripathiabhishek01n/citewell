// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { ExtractiveAnswerer, type Answerer } from '../src/core/extractive.ts';
import { checkDocument, checkQuestion, formatOf, LIMITS } from '../src/core/limits.ts';
import type { AnswerMode } from '../src/core/types.ts';
import { RateLimiter } from './rate-limit.ts';
import type { Store } from './store.ts';

export interface AppOptions {
  store: Store;
  /** Null when no API key is configured. */
  generative: Answerer | null;
  /** Folder with the built web app, or null to serve the API only. */
  webRoot?: string | null;
  requestsPerMinute?: number;
  generativePerMinute?: number;
}

const BASE = '/citewell/';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/**
 * Reads the body with a hard cap on memory. An upload somewhat over the limit is
 * read to its end and thrown away: closing the socket while the client is still
 * sending would show it a network error in place of the 413. A far larger one is cut off.
 */
async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const tooLarge = () => new HttpError(413, `The request is larger than ${Math.round(limit / 1024)} KB.`);
  const cutOff = limit * 4;
  if (Number(req.headers['content-length'] ?? 0) > cutOff) throw tooLarge();
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > cutOff) throw tooLarge();
    if (size > limit) parts.length = 0;
    else parts.push(part);
  }
  if (size > limit) throw tooLarge();
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(parts));
  } catch {
    throw new HttpError(400, 'The request body is not valid UTF-8.');
  }
}

const mediaType = (req: IncomingMessage) => (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();

async function readJson(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  // Insisting on this type also means another website cannot post here without a CORS preflight.
  if (mediaType(req) !== 'application/json') throw new HttpError(415, 'Send application/json.');
  let value: unknown;
  const body = await readBody(req, limit);
  try {
    value = JSON.parse(body);
  } catch {
    throw new HttpError(400, 'The request body is not valid JSON.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'Send a JSON object.');
  return value as Record<string, unknown>;
}

export function createApp(options: AppOptions): Server {
  const { store, generative, webRoot = null } = options;
  const extractive = new ExtractiveAnswerer();
  const general = new RateLimiter(options.requestsPerMinute ?? 120);
  const paid = new RateLimiter(options.generativePerMinute ?? 10);

  const limit = (limiter: RateLimiter, req: IncomingMessage, res: ServerResponse) => {
    const wait = limiter.take(req.socket.remoteAddress ?? 'unknown');
    if (wait > 0) {
      res.setHeader('retry-after', String(wait));
      throw new HttpError(429, `Too many requests. Try again in ${wait} s.`);
    }
  };

  async function upload(req: IncomingMessage, url: URL): Promise<unknown> {
    if (store.count() >= LIMITS.documents) throw new HttpError(409, `The library holds at most ${LIMITS.documents} documents.`);
    const type = mediaType(req);
    let input: { name: unknown; text: unknown; format: unknown };
    if (type === 'text/markdown' || type === 'text/plain') {
      const name = url.searchParams.get('name');
      input = { name, text: await readBody(req, LIMITS.documentBytes), format: type === 'text/markdown' ? 'markdown' : 'text' };
    } else {
      // JSON escaping can double the size of the text it carries.
      const body = await readJson(req, LIMITS.documentBytes * 2 + 4096);
      const guessed = typeof body.name === 'string' ? formatOf(body.name) : null;
      input = { name: body.name, text: body.text, format: body.format ?? guessed };
    }
    const checked = checkDocument(input);
    if (!checked.ok) throw new HttpError(400, checked.message);
    return store.add(checked.value);
  }

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJson(req, 16 * 1024);
    const question = checkQuestion(body.question);
    if (!question.ok) throw new HttpError(400, question.message);
    const mode: unknown = body.mode ?? ('extractive' satisfies AnswerMode);
    if (mode !== 'extractive' && mode !== 'generative') throw new HttpError(400, 'Mode must be extractive or generative.');
    if (mode === 'generative' && !generative) throw new HttpError(409, 'This server has no ANTHROPIC_API_KEY, so only extractive answers are available.');
    if (mode === 'generative') limit(paid, req, res);

    const library = await store.getLibrary();
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    });
    const answerer = mode === 'generative' && generative ? generative : extractive;
    try {
      for await (const event of answerer.answer(question.value, library, abort.signal)) {
        if (abort.signal.aborted) break;
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    } catch (error) {
      // The status line is already sent, so the failure has to travel as an event.
      console.error(error);
      res.write(`data: ${JSON.stringify({ type: 'error', message: 'The answer could not be completed.' })}\n\n`);
    }
    res.end();
  }

  async function serveWeb(path: string, res: ServerResponse): Promise<void> {
    if (!webRoot) throw new HttpError(404, 'Run npm run build first to serve the web app.');
    if (path === '/' || path === '/citewell') {
      res.writeHead(302, { location: BASE });
      res.end();
      return;
    }
    if (!path.startsWith(BASE)) throw new HttpError(404, 'Not found.');
    const file = normalize(join(webRoot, path.slice(BASE.length) || 'index.html'));
    if (!file.startsWith(normalize(webRoot) + sep)) throw new HttpError(404, 'Not found.');
    let content: Buffer | string;
    try {
      content = await readFile(file);
    } catch {
      throw new HttpError(404, 'Not found.');
    }
    if (file.endsWith('index.html')) {
      // Tells the web app that a server is present. The static build never has this tag.
      const flags = generative ? 'extractive generative' : 'extractive';
      content = content.toString('utf8').replace('</head>', `<meta name="citewell-server" content="${flags}"></head>`);
    }
    const immutable = path.startsWith(`${BASE}assets/`);
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(content);
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      throw new HttpError(400, 'Malformed URL.');
    }
    if (!path.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
      return serveWeb(path, res);
    }
    limit(general, req, res);
    const call = `${req.method} ${path}`;
    if (call === 'GET /api/health') {
      return sendJson(res, 200, { ok: true, documents: store.count(), modes: generative ? ['extractive', 'generative'] : ['extractive'] });
    }
    if (call === 'GET /api/documents') return sendJson(res, 200, store.list());
    if (call === 'POST /api/documents') return sendJson(res, 201, await upload(req, url));
    if (call === 'POST /api/answers') return answer(req, res);
    const id = /^\/api\/documents\/([\w-]{1,64})$/.exec(path)?.[1];
    if (id && req.method === 'DELETE') {
      if (!store.remove(id)) throw new HttpError(404, 'No such document.');
      res.writeHead(204).end();
      return;
    }
    throw new HttpError(404, 'Not found.');
  }

  return createServer((req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader(
      'content-security-policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
    );
    route(req, res).catch((error: unknown) => {
      const known = error instanceof HttpError;
      if (!known) console.error(error);
      if (res.headersSent) return void res.end();
      // Part of a refused upload may still be unread, so the connection is not reused.
      if (known && error.status === 413) res.setHeader('connection', 'close');
      sendJson(res, known ? error.status : 500, { error: known ? error.message : 'Something went wrong on the server.' });
    });
  });
}
