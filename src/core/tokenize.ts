// Copyright (c) 2026 Abhishek Tripathi. MIT License.
const WORD = /\p{N}+(?:[.,:]\p{N}+)*|[\p{L}\p{M}\p{N}]+(?:['’]\p{L}+)?/gu;

const STOPWORDS = new Set(
  `a about after all also am an and any anyone are as at be been before being but by can could did do does doing for from
  get gets getting give given go had has have having he her here him his how i if in into is it its just like many may me
  might more most much must my need needs no nor not of off on or our out over own per please she should so some such
  than that the their them then there these they this those to too under until up us use want was we were what when
  where which while who whom whose why will with would you your happen happens long tell someone something
  है हैं हो होता होती होते था थी थे का की के को में से और या पर यह वह ये वे इस उस अपना अपनी अपने मेरा मेरी मेरे मुझे मैं आप आपका आपकी आपके
  क्या कब कौन कैसे कहाँ कितना कितनी कितने किस ने भी तो ही तक एक लिए साथ जो कि जाता जाती करें करना`
    .split(/\s+/)
    .filter(Boolean),
);

/** A deliberately small suffix stripper. It only has to map word forms together, not find real roots. */
export function stem(word: string): string {
  if (/[ऀ-ॿ]/.test(word)) {
    const cut = word.replace(/(?:ियों|ियाँ|ाओं|ुओं|ों|ें|ीं)$/u, '');
    return cut.length >= 2 ? cut : word;
  }
  if (word.length <= 3 || /\p{N}/u.test(word)) return word;
  let w = word.replace(/['’]s$/, '').replace(/['’]/g, '');
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (/(?:ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(?:ss|us|sis)$/.test(w)) w = w.slice(0, -1);

  const beforeSuffix = w;
  w = w.replace(/(?:ations?|ments?|ingly|edly|ing|ed|ly|ions?|al|ance|ence)$/, '');
  if (w.length < 3 || !/[aeiouy]/.test(w)) w = beforeSuffix;
  else if (w !== beforeSuffix && /([bdfgmnprt])\1$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('y')) w = `${w.slice(0, -1)}i`;
  return w;
}

export function words(text: string): string[] {
  const normalised = text.normalize('NFC').replace(/[\u200c\u200d\u00ad]/g, '').toLowerCase();
  return (normalised.match(WORD) ?? []).map((w) => (/^\p{N}/u.test(w) ? w.replace(/,/g, '') : w));
}

/** Index terms: lower-cased, stop words dropped, lightly stemmed. */
export function terms(text: string): string[] {
  const out: string[] = [];
  for (const word of words(text)) {
    if (!STOPWORDS.has(word)) out.push(stem(word));
  }
  return out;
}

export function trigrams(term: string): string[] {
  const chars = [...`^${term}$`];
  const out: string[] = [];
  for (let i = 0; i + 3 <= chars.length; i++) out.push(chars.slice(i, i + 3).join(''));
  return out;
}

/** Dice coefficient over character trigrams, used to forgive a misspelt question word. */
export function similarity(a: string, b: string): number {
  const left = new Set(trigrams(a));
  const right = new Set(trigrams(b));
  if (left.size === 0 || right.size === 0) return a === b ? 1 : 0;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared++;
  return (2 * shared) / (left.size + right.size);
}
