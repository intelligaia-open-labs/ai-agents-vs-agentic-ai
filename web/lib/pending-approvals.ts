/**
 * In-memory store of pending HITL approval requests.
 *
 * When the agentic loop calls `request_human_approval`, the /api/run handler:
 *   1. Generates a request ID (the LLM's tool_use_id).
 *   2. Creates a Promise and stores {resolve} here keyed by ID.
 *   3. Streams an "approval-needed" SSE event to the client.
 *   4. Awaits the Promise.
 *
 * When the user clicks Approve/Deny in the UI, /api/approve looks up the ID,
 * resolves the Promise, and the agentic loop resumes with the answer.
 *
 * State is stashed on `globalThis` so the Map survives across the route
 * handlers' webpack bundles (Next.js dev mode bundles each route separately
 * and can otherwise give each its own module-level copy).
 *
 * This relies on the run and approve requests being served by the same Node.js
 * process. It works fine for local dev and any single-process deployment
 * (Render, Railway, Fly, a container on your own infra). It does NOT work on
 * Vercel-style serverless where each request runs in a separate sandbox.
 */
type Pending = {
  resolve: (decision: "approved" | "denied") => void;
  timeout: ReturnType<typeof setTimeout>;
};

const APPROVAL_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
const KEY = Symbol.for("ai-agents-demo:pending-approvals");

type WithStore = { [k: symbol]: Map<string, Pending> | undefined };
const g = globalThis as unknown as WithStore;
const pending: Map<string, Pending> = (g[KEY] ??= new Map<string, Pending>());

export function awaitApproval(
  requestId: string,
): Promise<"approved" | "denied"> {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      if (pending.delete(requestId)) {
        resolve("denied");
      }
    }, APPROVAL_TIMEOUT_MS);
    pending.set(requestId, { resolve, timeout });
  });
}

export function resolveApproval(
  requestId: string,
  decision: "approved" | "denied",
): boolean {
  const entry = pending.get(requestId);
  if (!entry) return false;
  clearTimeout(entry.timeout);
  pending.delete(requestId);
  entry.resolve(decision);
  return true;
}
