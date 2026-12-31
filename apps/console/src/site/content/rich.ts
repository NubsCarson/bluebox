export interface Piece {
  readonly words: string;
  readonly href?: string;
}

const LINK = /\[([^[\]()]+)\]\(((?:https?:\/)?\/[^\s()]*)\)/g;

export function piecesOf(text: string): readonly Piece[] {
  const pieces: Piece[] = [];
  let from = 0;
  for (const found of text.matchAll(LINK)) {
    const [whole, words = "", href = ""] = found;
    if (found.index > from) pieces.push({ words: text.slice(from, found.index) });
    pieces.push({ words, href });
    from = found.index + whole.length;
  }
  if (from < text.length) pieces.push({ words: text.slice(from) });
  return pieces;
}
