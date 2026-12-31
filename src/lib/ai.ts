import OpenAI from "openai";

// Gemini acepta el mismo formato que OpenAI, por eso se usa su librería
export const ai = new OpenAI({
  apiKey: process.env.GEMINI_API_KEY ?? "",
  baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
  timeout: 45_000,
});

export const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL ?? "gemini-3.5-flash-lite";

/** Convierte un texto en el vector con el que se busca dentro del PDF. */
export async function embed(text: string): Promise<number[]> {
  // Un texto por petición, para que cada uno tenga su propio vector
  const { data } = await ai.embeddings.create({
    model: "gemini-embedding-2",
    input: text,
    // Tiene que coincidir con el tamaño del índice de Pinecone
    dimensions: 1536,
  });
  return data[0].embedding;
}
