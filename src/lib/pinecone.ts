import { Pinecone } from "@pinecone-database/pinecone";
import { embed } from "@/lib/ai";
import type { Chunk } from "@/lib/chunks";

export const pinecone = new Pinecone({
  apiKey: process.env.PINECONE_API_KEY!,
});

/** Cada PDF tiene su propio espacio: una pregunta nunca llega a los documentos de otra persona. */
const space = (fileId: string) => pinecone.index("dash").namespace(fileId);

const PARALLEL = 5;

export async function saveChunks(fileId: string, chunks: Chunk[]) {
  for (let i = 0; i < chunks.length; i += PARALLEL) {
    const group = chunks.slice(i, i + PARALLEL);
    const vectors = await Promise.all(group.map((c) => embed(c.text)));
    await space(fileId).upsert(
      group.map((c, k) => ({ id: `${i + k}`, values: vectors[k], metadata: { text: c.text, page: c.page } }))
    );
  }
}

export async function searchChunks(fileId: string, question: string, count: number): Promise<Chunk[]> {
  const { matches } = await space(fileId).query({ vector: await embed(question), topK: count, includeMetadata: true });
  return matches
    .filter((m) => typeof m.metadata?.text === "string")
    // Los PDF anteriores a este formato guardan la página en «loc.pageNumber»
    .map((m) => ({ text: String(m.metadata!.text), page: Number(m.metadata!.page ?? m.metadata!["loc.pageNumber"] ?? 0) }));
}

export const deleteChunks = (fileId: string) => space(fileId).deleteAll();
