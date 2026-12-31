const SIZE = 2000;
const OVERLAP = 200;

export interface Chunk { page: number; text: string }

/**
 * Parte cada página en fragmentos de unas 350 palabras, cortando entre frases
 * cuando puede. Se solapan un poco para no separar una idea de su contexto.
 */
export function splitPages(pages: string[]): Chunk[] {
  const chunks: Chunk[] = [];
  pages.forEach((raw, i) => {
    const text = raw.replace(/\s+/g, " ").trim();
    for (let from = 0; from < text.length; ) {
      let to = Math.min(text.length, from + SIZE);
      if (to < text.length) {
        const slice = text.slice(from, to);
        const cut = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("? "), slice.lastIndexOf("! "));
        const space = slice.lastIndexOf(" ");
        if (cut > SIZE / 2) to = from + cut + 1;
        else if (space > SIZE / 2) to = from + space;
      }
      chunks.push({ page: i + 1, text: text.slice(from, to).trim() });
      if (to === text.length) break;
      from = to - OVERLAP;
    }
  });
  return chunks;
}
