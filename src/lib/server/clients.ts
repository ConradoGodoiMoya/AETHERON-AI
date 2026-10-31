import "server-only";
import OpenAI from "openai";
import { serverEnv } from "./env";

let openai: OpenAI | null = null;

/** Single AI client of the platform (chat, tools, embeddings). */
export function getOpenAI(): OpenAI {
  // The timeout covers the wait for the response to *start* (streams then run freely); a request
  // stalled before its first byte is aborted after 2 min and retried automatically.
  openai ??= new OpenAI({ apiKey: serverEnv.openaiKey, maxRetries: 2, timeout: 2 * 60 * 1000 });
  return openai;
}
