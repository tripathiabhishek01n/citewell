// Copyright (c) 2026 Abhishek Tripathi. MIT License.
import { seededRandom } from '../src/core/random.ts';
import type { AnswerEvent, SourceDoc } from '../src/core/types.ts';

export const doc = (text: string, over: Partial<SourceDoc> = {}): SourceDoc => ({ id: 'd', name: 'Doc', format: 'markdown', text, ...over });

export async function collect(events: AsyncIterable<AnswerEvent>): Promise<AnswerEvent[]> {
  const out: AnswerEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

const WORDS = [
  'ferry', 'ticket', 'refund', 'crew', 'harbour', 'e.g.', 'Dr.', '3.5', '₹1,200', 'naïve', 'café', 'Zürich', '**bold**', '*soft*',
  '`a * b`', '[link](https://example.org/a_b)', '__init__', '😀', '👩‍👩‍👧', '𝒳𝒴', 'यात्रा', 'टिकट', 'वापसी', 'क्षमा', 'ज़रूरी', '東京', 'مرحبا', 'e\u0301te\u0301', '|', '**', '_', '“quoted.”', '\u200d',
];
const ENDS = ['.', '!', '?', '।', '…', '。', '."', '', '...'];
const GAPS = ['\n\n', '\r\n\r\n', '\n', '\r\n', '\n\n\n', '\n   \n'];
const LEADS = ['', '# ', '### ', '- ', '  - ', '12. ', '> ', '| ', '    ', '```\n', '---\n', '| a | b |\n| --- | --- |\n| ', '\ufeff'];

/** A random, often malformed, Markdown document mixing scripts, emoji and line endings. */
export function randomDocument(seed: number): string {
  const random = seededRandom(seed);
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;
  let out = '';
  const blocks = 1 + Math.floor(random() * 12);
  for (let b = 0; b < blocks; b++) {
    out += pick(LEADS);
    const sentences = 1 + Math.floor(random() * 5);
    for (let s = 0; s < sentences; s++) {
      const length = random() < 0.05 ? 160 : 1 + Math.floor(random() * 12);
      out += Array.from({ length }, () => pick(WORDS)).join(random() < 0.05 ? '' : ' ') + pick(ENDS) + pick([' ', ' ', '  ', '\n', '']);
    }
    out += pick(GAPS);
  }
  return out;
}
