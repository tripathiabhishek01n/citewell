// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { loadSamples } from '../samples/load.ts';
import { createApp } from './app.ts';
import { DEFAULT_MODEL, GenerativeAnswerer } from './generative.ts';
import { Store } from './store.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 4141);
const apiKey = process.env.ANTHROPIC_API_KEY;
const model = process.env.CITEWELL_MODEL ?? DEFAULT_MODEL;

const store = new Store(process.env.CITEWELL_DB ?? root('data/citewell.db'), loadSamples());
const webRoot = existsSync(root('dist/index.html')) ? root('dist') : null;
const server = createApp({
  store,
  generative: apiKey ? new GenerativeAnswerer(new Anthropic({ apiKey }), model) : null,
  webRoot,
});

server.listen(port, host, () => {
  console.log(`Citewell is listening on http://${host}:${port}/citewell/`);
  console.log(apiKey ? `Generative answers are on (${model}).` : 'No ANTHROPIC_API_KEY: extractive answers only.');
  if (!webRoot) console.log('Web app not built. Run "npm run build" to serve it; the API works either way.');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
    server.closeAllConnections();
  });
}
