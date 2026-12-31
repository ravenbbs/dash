import { getDocumentProxy } from "unpdf";

/** Error que se puede contar tal cual en los registros: no revela nada del documento. */
export class PdfError extends Error {}

/** Más de esto en una sola página no es un documento normal. */
const MAX_CHARS_PER_PAGE = 20_000;

/** Descarga un archivo sin pasar nunca del tamaño indicado, diga lo que diga su cabecera. */
export async function download(url: string, maxBytes: number): Promise<Uint8Array> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) throw new PdfError(`no se pudo leer (${response.status})`);
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new PdfError("pesa más de lo permitido");
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

/** Texto de cada página. Cuenta las páginas antes de leerlas, para no gastar en un PDF que se va a rechazar. */
export async function readPdf(bytes: Uint8Array, maxPages: number): Promise<string[]> {
  // La extensión y el tipo los elige quien sube el archivo; el contenido, no
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!head.includes("%PDF-")) throw new PdfError("no es un PDF");

  const pdf = await getDocumentProxy(bytes, { disableFontFace: true }).catch(() => {
    throw new PdfError("está dañado o protegido con contraseña");
  });
  try {
    if (pdf.numPages > maxPages) throw new PdfError(`tiene ${pdf.numPages} páginas y el máximo es ${maxPages}`);
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      const text = content.items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
      pages.push(text.slice(0, MAX_CHARS_PER_PAGE));
    }
    if (!pages.some((p) => p.trim())) throw new PdfError("no contiene texto: parece escaneado");
    return pages;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
