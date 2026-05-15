/**
 * Provider-agnostic LLM-with-tools interface.
 *
 * Switch providers with the LLM_PROVIDER env var: 'anthropic' | 'openai' | 'ollama'.
 * The agent and agentic loops are written against this interface, so they don't
 * know which provider is underneath. Translation happens at the provider boundary.
 */
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

// ── Shared content-block types ───────────────────────────────────────────────

export interface TextBlock {
  type: "text";
  text: string;
}

export interface ToolUseBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** Anthropic-only; opaque to other providers. */
export interface ThinkingBlock {
  type: "thinking";
  thinking: string;
  signature?: string;
}

export interface ToolResultBlock {
  type: "tool_result";
  tool_use_id: string;
  content: string;
}

export type AssistantContentBlock = TextBlock | ToolUseBlock | ThinkingBlock;
export type UserContentBlock = TextBlock | ToolResultBlock;

export interface ChatMessage {
  role: "user" | "assistant";
  content: string | UserContentBlock[] | AssistantContentBlock[];
}

export interface ToolSchema {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: readonly string[];
  };
}

export interface ChatRequest {
  systemPrompt: string;
  messages: ChatMessage[];
  tools: ToolSchema[];
  maxTokens?: number;
  /** Request reasoning depth if the provider supports it. */
  reasoning?: boolean;
}

export type StopReason = "end_turn" | "tool_use" | "max_tokens" | "stop_sequence" | "other";

export interface ChatResponse {
  content: AssistantContentBlock[];
  stopReason: StopReason;
}

export interface LLMProvider {
  name: "anthropic" | "openai" | "ollama";
  modelInUse: string;
  chat(req: ChatRequest): Promise<ChatResponse>;
}

// ── Provider router ──────────────────────────────────────────────────────────

export function getProvider(): LLMProvider {
  const name = (process.env.LLM_PROVIDER ?? "anthropic").toLowerCase();
  switch (name) {
    case "anthropic":
      return anthropicProvider();
    case "openai":
      return openaiProvider();
    case "ollama":
      return ollamaProvider();
    default:
      throw new Error(
        `Unknown LLM_PROVIDER='${name}'. Set LLM_PROVIDER to one of: anthropic | openai | ollama.`,
      );
  }
}

export interface ProviderConfig {
  name: "anthropic" | "openai" | "ollama";
  apiKey?: string;
  model?: string;
  baseURL?: string;
}

/** Build a provider from explicit config (e.g. from a web request) instead of env. */
export function createProvider(cfg: ProviderConfig): LLMProvider {
  switch (cfg.name) {
    case "anthropic": {
      if (!cfg.apiKey) throw new Error("Anthropic provider requires an apiKey.");
      const client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseURL });
      const model = cfg.model ?? "claude-opus-4-7";
      return {
        name: "anthropic",
        modelInUse: model,
        chat: (req) => anthropicChat(client, model, req),
      };
    }
    case "openai": {
      if (!cfg.apiKey) throw new Error("OpenAI provider requires an apiKey.");
      const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL });
      const model = cfg.model ?? "gpt-4o";
      return {
        name: "openai",
        modelInUse: model,
        chat: (req) => openaiCompatChat(client, model, req, { supportsReasoning: model.startsWith("o") }),
      };
    }
    case "ollama": {
      const baseURL = cfg.baseURL ?? "http://localhost:11434/v1";
      const model = cfg.model ?? "llama3.1";
      const client = new OpenAI({ baseURL, apiKey: cfg.apiKey ?? "ollama" });
      return {
        name: "ollama",
        modelInUse: model,
        chat: (req) => openaiCompatChat(client, model, req, { supportsReasoning: false }),
      };
    }
  }
}

// ── Anthropic ────────────────────────────────────────────────────────────────

function anthropicProvider(): LLMProvider {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY not set. Either set it, or switch LLM_PROVIDER.");
  }
  const baseURL = process.env.ANTHROPIC_BASE_URL;
  const client = new Anthropic(baseURL ? { baseURL } : {});
  const model = process.env.ANTHROPIC_MODEL ?? "claude-opus-4-7";
  return {
    name: "anthropic",
    modelInUse: model,
    chat: (req) => anthropicChat(client, model, req),
  };
}

async function anthropicChat(
  client: Anthropic,
  model: string,
  req: ChatRequest,
): Promise<ChatResponse> {
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: req.maxTokens ?? 4096,
    system: [
      { type: "text", text: req.systemPrompt, cache_control: { type: "ephemeral" } },
    ],
    tools: req.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.input_schema as Anthropic.Tool.InputSchema,
    })),
    messages: req.messages.map(toAnthropicMessage),
  };
  if (req.reasoning) {
    params.thinking = { type: "adaptive" };
    params.output_config = { effort: "high" };
  }
  const resp = await client.messages.create(params);
  const content: AssistantContentBlock[] = [];
  for (const block of resp.content) {
    if (block.type === "text") {
      // Some Anthropic-compatible gateways omit the `text` field on empty
      // blocks. Coerce to string so downstream `.trim()` / equality checks
      // don't blow up.
      content.push({ type: "text", text: block.text ?? "" });
    } else if (block.type === "tool_use") {
      content.push({
        type: "tool_use",
        id: block.id,
        name: block.name,
        input: (block.input ?? {}) as Record<string, unknown>,
      });
    } else if (block.type === "thinking") {
      content.push({
        type: "thinking",
        thinking: block.thinking ?? "",
        signature: block.signature,
      });
    }
  }
  return { content, stopReason: normalizeAnthropicStop(resp.stop_reason) };
}

function toAnthropicMessage(m: ChatMessage): Anthropic.MessageParam {
  if (typeof m.content === "string") {
    return { role: m.role, content: m.content };
  }
  const blocks = m.content.map((b): Anthropic.ContentBlockParam => {
    switch (b.type) {
      case "text":
        return { type: "text", text: b.text };
      case "tool_use":
        return { type: "tool_use", id: b.id, name: b.name, input: b.input };
      case "thinking":
        return b.signature
          ? { type: "thinking", thinking: b.thinking, signature: b.signature }
          : { type: "text", text: b.thinking ? `[reasoning]: ${b.thinking}` : "" };
      case "tool_result":
        return { type: "tool_result", tool_use_id: b.tool_use_id, content: b.content };
    }
  });
  return { role: m.role, content: blocks };
}

function normalizeAnthropicStop(s: string | null): StopReason {
  switch (s) {
    case "end_turn":
    case "tool_use":
    case "max_tokens":
    case "stop_sequence":
      return s;
    default:
      return "other";
  }
}

// ── OpenAI + Ollama (shared OpenAI-compat code path) ─────────────────────────

function openaiProvider(): LLMProvider {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY not set. Either set it, or switch LLM_PROVIDER.");
  }
  const baseURL = process.env.OPENAI_BASE_URL;
  const client = new OpenAI(baseURL ? { baseURL } : {});
  const model = process.env.OPENAI_MODEL ?? "gpt-4o";
  return {
    name: "openai",
    modelInUse: model,
    chat: (req) => openaiCompatChat(client, model, req, { supportsReasoning: model.startsWith("o") }),
  };
}

function ollamaProvider(): LLMProvider {
  const baseURL = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434/v1";
  const model = process.env.OLLAMA_MODEL ?? "llama3.1";
  // Ollama exposes an OpenAI-compatible endpoint; SDK requires a non-empty apiKey.
  const client = new OpenAI({ baseURL, apiKey: "ollama" });
  return {
    name: "ollama",
    modelInUse: model,
    chat: (req) => openaiCompatChat(client, model, req, { supportsReasoning: false }),
  };
}

async function openaiCompatChat(
  client: OpenAI,
  model: string,
  req: ChatRequest,
  caps: { supportsReasoning: boolean },
): Promise<ChatResponse> {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: req.systemPrompt },
    ...flattenMessagesForOpenAI(req.messages),
  ];
  const tools: OpenAI.Chat.ChatCompletionTool[] = req.tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.input_schema as Record<string, unknown>,
    },
  }));

  const params: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming = {
    model,
    messages,
    tools,
    max_completion_tokens: req.maxTokens ?? 4096,
  };
  if (req.reasoning && caps.supportsReasoning) {
    (params as unknown as Record<string, unknown>).reasoning_effort = "high";
  }

  const resp = await client.chat.completions.create(params);
  const choice = resp.choices[0];
  const msg = choice.message;

  const content: AssistantContentBlock[] = [];
  if (msg.content) content.push({ type: "text", text: msg.content });
  if (msg.tool_calls) {
    for (const tc of msg.tool_calls) {
      if (tc.type !== "function") continue;
      let input: Record<string, unknown> = {};
      try {
        input = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        input = { _parse_error: tc.function.arguments };
      }
      content.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
    }
  }

  let stopReason: StopReason = "other";
  switch (choice.finish_reason) {
    case "stop":
      stopReason = "end_turn";
      break;
    case "tool_calls":
      stopReason = "tool_use";
      break;
    case "length":
      stopReason = "max_tokens";
      break;
    case "function_call":
      stopReason = "tool_use";
      break;
    default:
      stopReason = "other";
  }
  return { content, stopReason };
}

function flattenMessagesForOpenAI(
  msgs: ChatMessage[],
): OpenAI.Chat.ChatCompletionMessageParam[] {
  const out: OpenAI.Chat.ChatCompletionMessageParam[] = [];
  for (const m of msgs) {
    if (typeof m.content === "string") {
      out.push({ role: m.role, content: m.content } as OpenAI.Chat.ChatCompletionMessageParam);
      continue;
    }

    if (m.role === "assistant") {
      const blocks = m.content as AssistantContentBlock[];
      const text = blocks
        .filter((b): b is TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      const toolCalls: OpenAI.Chat.ChatCompletionMessageToolCall[] = blocks
        .filter((b): b is ToolUseBlock => b.type === "tool_use")
        .map((b) => ({
          id: b.id,
          type: "function",
          function: { name: b.name, arguments: JSON.stringify(b.input) },
        }));
      const assistantMsg: OpenAI.Chat.ChatCompletionAssistantMessageParam = {
        role: "assistant",
        content: text || null,
      };
      if (toolCalls.length > 0) assistantMsg.tool_calls = toolCalls;
      out.push(assistantMsg);
      continue;
    }

    // user role: split into tool messages (one per tool_result) and a text message
    const blocks = m.content as UserContentBlock[];
    for (const b of blocks) {
      if (b.type === "tool_result") {
        out.push({ role: "tool", tool_call_id: b.tool_use_id, content: b.content });
      }
    }
    const textBlocks = blocks.filter((b): b is TextBlock => b.type === "text");
    if (textBlocks.length > 0) {
      out.push({ role: "user", content: textBlocks.map((b) => b.text).join("\n") });
    }
  }
  return out;
}
