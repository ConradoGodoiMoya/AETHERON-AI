import "server-only";
import { friendlyLlmError } from "./llm-errors";

const HEARTBEAT_MS = 15_000;

/**
 * Wraps an async event source into a Server-Sent Events response.
 * - `event:` + `id:` + `data:` per event; a thrown error becomes a final `error` event.
 * - Comment heartbeats keep proxies/load balancers from closing idle streams while
 *   the model is thinking.
 * - `retry:` advertises the reconnect delay to EventSource-style clients.
 * - Cancelling the response (client disconnect) runs the source's `finally` blocks.
 */
export function sseResponse<E extends { type: string }>(source: AsyncIterable<E>, init?: { headers?: HeadersInit }): Response {
  const encoder = new TextEncoder();
  const iterator = source[Symbol.asyncIterator]();
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  let id = 0;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Flush headers + a first frame immediately so the client sees the stream open.
      controller.enqueue(encoder.encode(`retry: 3000\n: open\n\n`));
      heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
      }, HEARTBEAT_MS);
    },
    async pull(controller) {
      try {
        const { value, done } = await iterator.next();
        if (done) {
          closed = true;
          clearInterval(heartbeat);
          controller.close();
          return;
        }
        id += 1;
        controller.enqueue(encoder.encode(`id: ${id}\nevent: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`));
      } catch (err) {
        console.error("[sse]", err);
        const message = friendlyLlmError(err);
        closed = true;
        clearInterval(heartbeat);
        controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ type: "error", message })}\n\n`));
        controller.close();
      }
    },
    async cancel() {
      closed = true;
      clearInterval(heartbeat);
      await iterator.return?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...init?.headers,
    },
  });
}
