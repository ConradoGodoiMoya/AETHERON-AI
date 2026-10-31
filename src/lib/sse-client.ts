/**
 * Minimal SSE reader over fetch (EventSource cannot POST a JSON body).
 *
 * Retry policy: a run is not idempotent (it executes tools and persists messages), so
 * only failures *before the stream opens* are retried — network errors and 408/429/502/503/504 —
 * with exponential backoff. A stream that drops mid-way surfaces as an error instead of
 * silently replaying the run.
 */

const RETRYABLE_STATUS = new Set([408, 429, 502, 503, 504]);

export interface SSEOptions {
  signal?: AbortSignal;
  /** Attempts before the stream opens (default 3). */
  retries?: number;
  onRetry?: (attempt: number, delayMs: number, reason: string) => void;
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Machine-readable error code from the API body (e.g. "no_credits"). */
    readonly code?: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

async function open(url: string, body: unknown, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    throw new HttpError(data.error ?? `HTTP ${res.status}`, res.status, data.code);
  }
  return res.body;
}

export async function postSSE<E>(
  url: string,
  body: unknown,
  onEvent: (event: E) => void,
  options: SSEOptions | AbortSignal = {},
): Promise<void> {
  const opts: SSEOptions = options instanceof AbortSignal ? { signal: options } : options;
  const maxAttempts = Math.max(1, opts.retries ?? 3);

  let stream: ReadableStream<Uint8Array> | null = null;
  for (let attempt = 1; !stream; attempt++) {
    try {
      stream = await open(url, body, opts.signal);
    } catch (err) {
      const aborted = opts.signal?.aborted || (err instanceof DOMException && err.name === "AbortError");
      const retryable = !aborted && (err instanceof TypeError || (err instanceof HttpError && RETRYABLE_STATUS.has(err.status)));
      if (!retryable || attempt >= maxAttempts) throw err;
      const delay = Math.min(8000, 500 * 2 ** (attempt - 1)) + Math.random() * 250;
      opts.onRetry?.(attempt, delay, err instanceof Error ? err.message : "falha de rede");
      await sleep(delay, opts.signal);
    }
  }

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      throw new Error(`Conexão perdida durante o streaming: ${err instanceof Error ? err.message : "erro de rede"}`);
    }
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });

    let boundary: number;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      // Comment lines (": ping") and retry/id fields carry no payload.
      const data = frame
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data) onEvent(JSON.parse(data) as E);
    }
  }
}
