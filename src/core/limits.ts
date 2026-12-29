// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import type { DocFormat } from './types.ts';

/** Shared by the browser and the server, so both refuse the same input with the same words. */
export const LIMITS = {
  documentBytes: 512 * 1024,
  documents: 50,
  nameLength: 80,
  questionLength: 400,
} as const;

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

export interface NewDocument {
  name: string;
  text: string;
  format: DocFormat;
}

export function formatOf(filename: string): DocFormat | null {
  if (/\.(md|markdown)$/i.test(filename)) return 'markdown';
  if (/\.(txt|text)$/i.test(filename)) return 'text';
  return null;
}

export function checkDocument(input: { name: unknown; text: unknown; format: unknown }): Checked<NewDocument> {
  const { name, text, format } = input;
  if (typeof name !== 'string' || name.trim() === '') return { ok: false, message: 'Give the document a name.' };
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, message: 'The document is empty.' };
  if (format !== 'markdown' && format !== 'text') return { ok: false, message: 'Only plain text and Markdown files are supported.' };
  if (new TextEncoder().encode(text).length > LIMITS.documentBytes) {
    return { ok: false, message: `The document is larger than ${LIMITS.documentBytes / 1024} KB.` };
  }
  // A NUL byte, or many replacement characters, means this was never a UTF-8 text file.
  if (text.includes('\u0000') || (text.match(/\ufffd/g)?.length ?? 0) > 20) {
    return { ok: false, message: 'This does not look like a UTF-8 text file.' };
  }
  const clean = name.replace(/\p{Cc}/gu, ' ').trim().slice(0, LIMITS.nameLength);
  return clean ? { ok: true, value: { name: clean, text, format } } : { ok: false, message: 'Give the document a name.' };
}

export function checkQuestion(question: unknown): Checked<string> {
  if (typeof question !== 'string' || question.trim() === '') return { ok: false, message: 'Type a question first.' };
  if (question.length > LIMITS.questionLength) {
    return { ok: false, message: `Keep the question under ${LIMITS.questionLength} characters.` };
  }
  return { ok: true, value: question.trim() };
}
