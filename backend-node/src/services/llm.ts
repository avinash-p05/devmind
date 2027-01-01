/**
 * Model access: the only module that calls a chat model or an embedding model.
 *
 * Ollama (local development) and the OpenAI API (production) speak the same API, so one
 * OpenAI SDK client covers both; only LLM_BASE_URL, LLM_API_KEY and LLM_MODEL change.
 */
import OpenAI from "openai";
import { getSettings } from "../core/config.ts";
import { logger } from "../core/logger.ts";
import { embedLocally } from "./embedding/local.ts";

export type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export type ChatResult = {
  text: string;
  promptTokens: number;
  completionTokens: number;
};

export type Chat = (messages: ChatMessage[]) => Promise<ChatResult>;

let client: OpenAI | undefined;

// Created once: the client reuses its HTTP connections, which avoids a new TCP + TLS handshake
// on every request.
function getClient(): OpenAI {
  const settings = getSettings();
  client ??= new OpenAI({
    baseURL: settings.llmBaseUrl,
    apiKey: settings.llmApiKey.reveal(),
    timeout: settings.llmTimeoutSeconds * 1000,
  });
  return client;
}

/** The request body for one chat call: deterministic, and capped in cost. */
export function chatRequest(messages: ChatMessage[]) {
  const { llmBaseUrl, llmModel, maxCompletionTokens } = getSettings();
  return {
    model: llmModel,
    messages,
    temperature: 0,
    // OpenAI uses max_completion_tokens (newer models reject max_tokens). Ollama's
    // OpenAI-compatible API silently ignores max_completion_tokens and honours max_tokens.
    ...(llmBaseUrl.includes("api.openai.com")
      ? { max_completion_tokens: maxCompletionTokens }
      : { max_tokens: maxCompletionTokens }),
  };
}

export const chat: Chat = async (messages) => {
  const response = await getClient().chat.completions.create(chatRequest(messages));
  const choice = response.choices[0];
  if (choice?.finish_reason === "length") {
    logger.warn(`Answer cut off at ${getSettings().maxCompletionTokens} tokens`);
  }
  return {
    text: choice?.message.content ?? "",
    promptTokens: response.usage?.prompt_tokens ?? 0,
    completionTokens: response.usage?.completion_tokens ?? 0,
  };
};

/** Return one unit-length vector per text, so cosine similarity is a dot product. */
export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const settings = getSettings();
  let vectors: number[][];
  if (settings.embeddingProvider === "openai") {
    const response = await getClient().embeddings.create({
      model: settings.openaiEmbeddingModel,
      input: texts,
      dimensions: settings.embeddingDimension, // text-embedding-3-* can be shortened
    });
    vectors = response.data.map((item) => item.embedding);
  } else {
    vectors = await embedLocally(texts);
  }
  const wrong = vectors.find((vector) => vector.length !== settings.embeddingDimension);
  if (wrong) {
    throw new Error(
      `embedding model returned ${wrong.length} dimensions, ` +
        `EMBEDDING_DIMENSION is ${settings.embeddingDimension}`,
    );
  }
  return vectors.map(normalize);
}

function normalize(vector: number[]): number[] {
  const length = Math.max(Math.hypot(...vector), 1e-12);
  return vector.map((value) => value / length);
}

export function providerInfo() {
  const settings = getSettings();
  return {
    llm_base_url: settings.llmBaseUrl,
    llm_model: settings.llmModel,
    embedding_provider: settings.embeddingProvider,
  };
}
