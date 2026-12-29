// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { parseBlocks, readable, type Block } from './parse.ts';
import { splitSentences } from './sentences.ts';
import type { Passage, Sentence, SourceDoc } from './types.ts';

const TARGET_WORDS = 70;
const MIN_WORDS = 18;

const countWords = (text: string) => text.split(/\s+/).length;

function blockSentences(block: Block, context: string): Sentence[] {
  if (block.type === 'row') {
    return [{ start: block.start, end: block.end, text: readable(block.mask), context }];
  }
  return splitSentences(block.mask).map(({ start, end }) => ({
    start: block.start + start,
    end: block.start + end,
    text: readable(block.mask.slice(start, end)),
    context,
  }));
}

/**
 * Structure-aware chunking. A passage never crosses a heading, closes at a block boundary once it is
 * big enough, and only splits a block (at a sentence end) when that block alone is over the target.
 */
export function chunk(doc: SourceDoc): Passage[] {
  const passages: Passage[] = [];
  const path: { level: number; title: string }[] = [];
  let open: Sentence[] = [];
  let openWords = 0;
  let sectionStart = 0;
  let leadIn = '';
  let header = '';

  const close = () => {
    if (open.length === 0) return;
    const previous = passages.at(-1);
    if (openWords < MIN_WORDS && previous && passages.length > sectionStart) {
      previous.sentences.push(...open);
      previous.end = open.at(-1)!.end;
      previous.text = previous.sentences.map((s) => s.text).join(' ');
    } else {
      passages.push({
        id: `${doc.id}:${passages.length}`,
        docId: doc.id,
        docName: doc.name,
        headings: path.map((h) => h.title),
        start: open[0]!.start,
        end: open.at(-1)!.end,
        sentences: open,
        text: open.map((s) => s.text).join(' '),
      });
    }
    open = [];
    openWords = 0;
  };

  for (const block of parseBlocks(doc.text, doc.format)) {
    if (block.type === 'heading') {
      close();
      while (path.length > 0 && path.at(-1)!.level >= block.level) path.pop();
      path.push({ level: block.level, title: readable(block.mask) });
      sectionStart = passages.length;
      leadIn = '';
      continue;
    }
    if (block.type === 'rule') continue;
    if (block.type === 'row' && block.headerRow) {
      header = readable(block.mask);
      continue;
    }

    const context = block.type === 'row' ? header : block.type === 'item' ? leadIn : '';
    const attached = context !== '';
    if (!attached && openWords >= TARGET_WORDS) close();
    for (const sentence of blockSentences(block, context)) {
      const size = countWords(sentence.text);
      if (openWords > 0 && openWords + size > TARGET_WORDS * 1.6) close();
      open.push(sentence);
      openWords += size;
    }
    if (block.type !== 'item' && block.type !== 'row') {
      leadIn = open.at(-1)?.text.endsWith(':') ? open.at(-1)!.text : '';
    }
  }
  close();
  return passages;
}

/** What gets indexed for a passage: its own text plus the headings it sits under. */
export function indexText(passage: Passage): string {
  const headerRows = [...new Set(passage.sentences.map((s) => s.context))].filter(Boolean);
  return [passage.docName, ...passage.headings, ...headerRows, passage.text].join(' \n');
}
