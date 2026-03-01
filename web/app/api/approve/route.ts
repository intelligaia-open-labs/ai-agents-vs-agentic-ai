import { NextRequest } from "next/server";
import { resolveApproval } from "../../../lib/pending-approvals";

export const runtime = "nodejs";

interface ApproveRequest {
  tool_use_id: string;
  decision: "approved" | "denied";
}

export async function POST(req: NextRequest) {
  let body: ApproveRequest;
  try {
    body = (await req.json()) as ApproveRequest;
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const { tool_use_id, decision } = body;
  if (!tool_use_id) {
    return Response.json({ error: "tool_use_id required" }, { status: 400 });
  }
  if (decision !== "approved" && decision !== "denied") {
    return Response.json(
      { error: "decision must be 'approved' or 'denied'" },
      { status: 400 },
    );
  }
  const ok = resolveApproval(tool_use_id, decision);
  if (!ok) {
    return Response.json(
      { error: "no pending approval for that tool_use_id" },
      { status: 404 },
    );
  }
  return Response.json({ ok: true });
}
