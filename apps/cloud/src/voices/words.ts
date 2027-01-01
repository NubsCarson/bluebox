export const PLAIN_WORDS: readonly string[] = [
  "apple", "basket", "blanket", "bottle", "bridge", "butter", "button", "candle",
  "carpet", "castle", "chicken", "coffee", "corner", "cotton", "dinner", "doctor",
  "dragon", "elephant", "engine", "farmer", "feather", "finger", "forest", "garden",
  "guitar", "hammer", "island", "jacket", "kitchen", "ladder", "lemon", "letter",
  "marble", "market", "mirror", "monkey", "morning", "mountain", "needle", "ocean",
  "orange", "paper", "pencil", "pepper", "picture", "pillow", "planet", "pocket",
  "potato", "rabbit", "river", "rocket", "saddle", "shadow", "silver", "spider",
  "summer", "table", "ticket", "tiger", "tomato", "umbrella", "window", "yellow",
];

const RANDOM_WORDS = 3;
const MOST_WORDS_HEARD = 1_000;

export interface Heard {
  readonly randomWordsInOrder: boolean;
  readonly heardWords: number;
  readonly allWords: number;
}

/** @throws {never} */
export function newSentence(): string {
  const left = [...PLAIN_WORDS];
  const words = Array.from(crypto.getRandomValues(new Uint32Array(RANDOM_WORDS)), (number) => left.splice(number % left.length, 1)[0]);
  return `My name is my own, this is my voice, and I agree that Bluebox makes a copy of it. My words are ${words.join(", ")}.`;
}

/** @throws {never} */
function wordsOf(text: string): readonly string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** @throws {never} */
function inOrder(wanted: readonly string[], said: readonly string[]): boolean {
  let found = 0;
  for (const word of said) {
    if (word === wanted[found]) found += 1;
  }
  return found === wanted.length;
}

/** @throws {never} */
function sharedInOrder(wanted: readonly string[], said: readonly string[]): number {
  let row = wanted.map(() => 0);
  for (const word of said) {
    let before = 0;
    let last = 0;
    row = row.map((above, at) => {
      last = wanted[at] === word ? before + 1 : Math.max(above, last);
      before = above;
      return last;
    });
  }
  return row.at(-1) ?? 0;
}

/** @throws {never} */
export function compareWords(sentence: string, transcript: string): Heard {
  const wanted = wordsOf(sentence);
  const said = wordsOf(transcript).slice(0, MOST_WORDS_HEARD);
  return {
    randomWordsInOrder: inOrder(wanted.slice(-RANDOM_WORDS), said),
    heardWords: sharedInOrder(wanted, said),
    allWords: wanted.length,
  };
}
