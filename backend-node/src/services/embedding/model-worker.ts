/** The worker thread behind local.ts: loads the ONNX embedding model and answers requests. */
import { parentPort, workerData } from "node:worker_threads";
import {
  AutoModel,
  AutoTokenizer,
  type PreTrainedModel,
  type PreTrainedTokenizer,
  type Tensor,
} from "@huggingface/transformers";

export type ModelOptions = { model: string; threads: number; batchSize: number };
export type EmbedRequest = { id: number; texts: string[] };
export type EmbedReply = { id: number; vectors: number[][] } | { id: number; error: string };

// The ONNX export that Python's fastembed uses for this model. Same weights = same vectors, so
// both backends can share one index and one MIN_SCORE.
const ONNX_EXPORTS: Record<string, string> = {
  "BAAI/bge-small-en-v1.5": "Qdrant/bge-small-en-v1.5-onnx-Q",
};
const MAX_TOKENS = 512;

const options = workerData as ModelOptions;
let loading: ReturnType<typeof load> | undefined;

async function load(): Promise<{ tokenizer: PreTrainedTokenizer; model: PreTrainedModel }> {
  const name = ONNX_EXPORTS[options.model] ?? options.model;
  const exported = name !== options.model;
  const [tokenizer, model] = await Promise.all([
    AutoTokenizer.from_pretrained(name),
    AutoModel.from_pretrained(name, {
      dtype: "fp32",
      session_options: { intraOpNumThreads: options.threads },
      // fastembed's export keeps the model file at the top level instead of in onnx/.
      ...(exported ? { subfolder: "", model_file_name: "model_optimized" } : {}),
    }),
  ]);
  return { tokenizer, model };
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  loading ??= load();
  const { tokenizer, model } = await loading.catch((error) => {
    loading = undefined; // e.g. the download failed: try again on the next request
    throw error;
  });
  const inputs = tokenizer(texts, { padding: true, truncation: true, max_length: MAX_TOKENS });
  restoreSeparators(inputs.input_ids, inputs.attention_mask, tokenizer);
  const { last_hidden_state: hidden } = (await model(inputs)) as { last_hidden_state: Tensor };
  // bge models use the first token's ([CLS]) output as the embedding of the whole text.
  const [rows = 0, tokens = 0, size = 0] = hidden.dims;
  const data = hidden.data as Float32Array;
  return Array.from({ length: rows }, (_, row) => {
    const start = row * tokens * size;
    return Array.from(data.subarray(start, start + size));
  });
}

/**
 * Truncating in transformers.js also cuts off the closing [SEP] token, which the model was
 * trained to expect (and which Python's tokenizer keeps). Put it back on truncated rows.
 */
function restoreSeparators(ids: Tensor, mask: Tensor, tokenizer: PreTrainedTokenizer): void {
  const [rows = 0, tokens = 0] = ids.dims;
  const separator = tokenizer.sep_token_id;
  if (tokens < MAX_TOKENS || separator == null) return;
  const idData = ids.data as BigInt64Array;
  const maskData = mask.data as BigInt64Array;
  for (let row = 0; row < rows; row++) {
    const last = row * tokens + tokens - 1;
    if (maskData[last] === 1n) idData[last] = BigInt(separator);
  }
}

async function embedAll(texts: string[]): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += options.batchSize) {
    vectors.push(...(await embedBatch(texts.slice(start, start + options.batchSize))));
  }
  return vectors;
}

parentPort?.on("message", async ({ id, texts }: EmbedRequest) => {
  let reply: EmbedReply;
  try {
    reply = { id, vectors: await embedAll(texts) };
  } catch (error) {
    reply = { id, error: error instanceof Error ? error.message : String(error) };
  }
  parentPort?.postMessage(reply);
});
