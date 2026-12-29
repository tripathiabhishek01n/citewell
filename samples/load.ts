// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { readFileSync } from 'node:fs';
import manifest from './manifest.json' with { type: 'json' };
import type { SourceDoc } from '../src/core/types.ts';

/** The sample documents, read from disk. Used by the server, the evaluation and the tests. */
export function loadSamples(): SourceDoc[] {
  return manifest.map(({ id, name, file }) => ({
    id,
    name,
    format: file.endsWith('.md') ? 'markdown' : 'text',
    text: readFileSync(new URL(`./${file}`, import.meta.url), 'utf8'),
    sample: true,
  }));
}
