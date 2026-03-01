/** Helpers for building SSE responses in Next.js Route Handlers. */

export type SSEEvent =
  | {
      kind: "audit";
      actor: "AI Agent" | "Agentic AI";
      entry: unknown;
    }
  | {
      kind: "approval-needed";
      tool_use_id: string;
      proposed_action: string;
      rationale: string;
      blast_radius: "low" | "medium" | "high";
      confidence: number;
    }
  | {
      kind: "outcome";
      actor: "AI Agent" | "Agentic AI";
      outcome: unknown;
    }
  | {
      kind: "provider";
      name: string;
      model: string;
    }
  | { kind: "error"; actor: "AI Agent" | "Agentic AI" | "system"; message: string }
  | { kind: "done" };

export function sseFormat(event: SSEEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export function sseResponse(
  startWriting: (write: (event: SSEEvent) => void, close: () => void) => Promise<void> | void,
): Response {
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      const write = (event: SSEEvent) => {
        if (closed) return;
        controller.enqueue(encoder.encode(sseFormat(event)));
      };
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      try {
        await startWriting(write, close);
      } catch (err) {
        write({
          kind: "error",
          actor: "system",
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        write({ kind: "done" });
        close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
