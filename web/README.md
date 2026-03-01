# Web UI

Browser-based viewing surface for the same demo. Two streaming columns side-by-side, **a real Approve/Deny modal** when the Agentic system hits its governance gate, and bring-your-own-key for the LLM provider so visitors never expose their credentials to anyone but the LLM endpoint itself.

Built for two audiences:

- **Live presentation** — present this on a projector. When the governance gate fires, you (or someone in the room) clicks Approve/Deny in real time. That moment lands with execs in a way a terminal trace doesn't.
- **Self-serve learning** — deploy publicly, point people at the URL, let them paste their own key and run the scenarios on their own dime.

## Run locally

```sh
cd web
npm install
npm run dev
```

Opens at http://localhost:3000. The UI uses the visitor's API key directly from the form — no `.env` setup needed for the web app itself.

## How the BYOK flow works

1. Visitor pastes their key in the provider form (password input; never persisted, never logged).
2. Browser POSTs `{ scenarioId, provider: { name, apiKey, model, baseURL } }` to `/api/run`.
3. The Next.js server uses that key to instantiate the provider, runs both agent and agentic loops in parallel, and streams audit events back as Server-Sent Events.
4. When the Agentic loop hits `request_human_approval`, the server sends an `approval-needed` SSE event and pauses awaiting the user's decision.
5. The UI shows the modal. Approve or Deny POSTs to `/api/approve`, which resolves the server-side promise; the agentic loop resumes.

The visitor's API key is held in memory for the duration of one request and discarded. It is not stored, logged, or written to disk. (Confirm this in `app/api/run/route.ts` — the key flows straight from request body to `createProvider` and is gone when the response stream closes.)

## Deployment

Works on any Node.js host that supports long-lived HTTP connections (Render, Railway, Fly.io, your own container infra). **It does not work on Vercel's serverless runtime** because the HITL flow keeps an in-memory pending-approval Map between the SSE request and the approve POST — Vercel's per-request sandbox model breaks that. If you need Vercel, swap the in-memory Map in `lib/pending-approvals.ts` for KV (Upstash, Vercel KV) and the rest works unchanged.

## What's here

```
web/
├── app/
│   ├── layout.tsx
│   ├── page.tsx               # single-page UI
│   ├── globals.css            # Tailwind v4 + small custom theme
│   └── api/
│       ├── run/route.ts       # SSE: streams audit events from both runs
│       └── approve/route.ts   # POST: resolves a pending HITL promise
├── components/
│   ├── ControlBar.tsx         # scenario picker + BYOK provider form + Run button
│   ├── AuditColumn.tsx        # streaming audit trace for one actor
│   └── ApprovalModal.tsx      # governance-gate modal with Approve / Deny
├── lib/
│   ├── pending-approvals.ts   # in-memory map of awaiting HITL promises
│   └── sse.ts                 # SSE response helper
└── ...
```

All agent / agentic / scenarios / tool code lives in the **parent** `src/` directory and is imported via the `webpack.extensionAlias` config in `next.config.ts`. The CLI and the web UI run against the exact same loop — touching the agent code from one updates both.

## Limitations of the web UI vs the CLI

- No `compare:all` mode in one shot — the web UI runs one scenario at a time. That's deliberate; for a live demo you only want one scenario on screen.
- No persistent run history. Refresh the page and the trace is gone. (For an artifact, use the CLI and check in `traces/*.md`.)
- Single concurrent run per server process is what's tested. In-memory state means concurrent multi-user sessions can mostly coexist (each approval has its own ID) but it's not designed for high concurrency.
