import { OpenAIEmbeddings } from "@langchain/openai";
import OpenAI from "openai";

// Gemini acepta el mismo formato que OpenAI, por eso se usan sus librerías
const baseURL = "https://generativelanguage.googleapis.com/v1beta/openai/";
const apiKey = process.env.GEMINI_API_KEY ?? "";

export const ai = new OpenAI({ apiKey, baseURL });

export const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL ?? "gemini-3.5-flash-lite";

/** Convierte texto en vectores para buscar dentro del PDF. */
export const createEmbeddings = () =>
  new OpenAIEmbeddings({
    openAIApiKey: apiKey,
    modelName: "gemini-embedding-2",
    // Tiene que coincidir con el tamaño del índice de Pinecone
    dimensions: 1536,
    // Una página por petición, para que cada una tenga su propio vector
    batchSize: 1,
    configuration: { baseURL },
  });
