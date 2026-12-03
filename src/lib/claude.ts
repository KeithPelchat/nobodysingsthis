import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import type { BetaContentBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";

let client: Anthropic | null = null;
function anthropic() {
  // Reads ANTHROPIC_API_KEY from the environment.
  if (!client) client = new Anthropic({ timeout: 25_000, maxRetries: 1 });
  return client;
}

export const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";

export class ClaudeRefusal extends Error {}

/**
 * One structured-output call. Returns the parsed object.
 * Uses server-side refusal fallbacks so a false-positive safety decline is retried
 * on another model inside the same call.
 */
export async function claudeJson<S extends z.ZodType>(opts: {
  schema: S;
  system: string;
  /** Text, or content blocks (for example photos plus text). */
  user: string | BetaContentBlockParam[];
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  /** Per-call timeout; the client default is 25 s. */
  timeoutMs?: number;
}): Promise<z.infer<S>> {
  const res = await anthropic().beta.messages.parse(
    {
    model: CLAUDE_MODEL,
    max_tokens: opts.maxTokens ?? 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
    output_config: {
      effort: opts.effort ?? "low",
      format: betaZodOutputFormat(opts.schema),
    },
    },
    opts.timeoutMs ? { timeout: opts.timeoutMs } : undefined,
  );
  if (res.stop_reason === "refusal") throw new ClaudeRefusal("Model declined the request");
  if (res.parsed_output == null) throw new Error(`No structured output (stop_reason ${res.stop_reason})`);
  return res.parsed_output as z.infer<S>;
}
