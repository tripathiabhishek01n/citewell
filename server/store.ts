// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Library } from '../src/core/library.ts';
import type { NewDocument } from '../src/core/limits.ts';
import type { SourceDoc } from '../src/core/types.ts';

interface Row {
  id: string;
  name: string;
  format: string;
  text: string;
  sample: number;
}

const toDoc = (row: Row): SourceDoc => ({
  id: row.id,
  name: row.name,
  format: row.format === 'markdown' ? 'markdown' : 'text',
  text: row.text,
  sample: row.sample === 1,
});

/** Documents live in SQLite. The search index is derived from them and rebuilt after a change. */
export class Store {
  private readonly db: DatabaseSync;
  private library: Promise<Library> | null = null;

  constructor(path: string, samples: SourceDoc[] = []) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS documents (
        position INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        format TEXT NOT NULL CHECK (format IN ('markdown', 'text')),
        text TEXT NOT NULL,
        sample INTEGER NOT NULL DEFAULT 0
      ) STRICT;
    `);
    // user_version marks that the samples were offered once, so deleting them all is respected.
    const seeded = (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version > 0;
    if (!seeded) {
      this.db.exec('BEGIN');
      for (const doc of samples) this.insert(doc);
      this.db.exec('PRAGMA user_version = 1; COMMIT');
    }
  }

  list(): SourceDoc[] {
    return (this.db.prepare('SELECT * FROM documents ORDER BY position').all() as unknown as Row[]).map(toDoc);
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM documents').get() as { n: number }).n;
  }

  add(input: NewDocument): SourceDoc {
    const doc: SourceDoc = { id: randomUUID(), sample: false, ...input };
    this.insert(doc);
    this.library = null;
    return doc;
  }

  remove(id: string): boolean {
    const removed = this.db.prepare('DELETE FROM documents WHERE id = ?').run(id).changes > 0;
    if (removed) this.library = null;
    return removed;
  }

  /** Concurrent questions share one build. A change starts a new one; answers in flight keep the old. */
  getLibrary(): Promise<Library> {
    this.library ??= Library.build(this.list());
    return this.library;
  }

  close(): void {
    this.db.close();
  }

  private insert(doc: SourceDoc): void {
    this.db
      .prepare('INSERT INTO documents (id, name, format, text, sample) VALUES (?, ?, ?, ?, ?)')
      .run(doc.id, doc.name, doc.format, doc.text, doc.sample ? 1 : 0);
  }
}
