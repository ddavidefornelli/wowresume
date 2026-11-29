/**
 * Server-side: one structured-output call to a model on OpenRouter.
 * Env: OPENROUTER_API_KEY (required), OPENROUTER_MODEL (optional).
 */

import type { z } from "zod";

const OPENROUTER = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "anthropic/claude-sonnet-5.5";

/** One structured-output call through OpenRouter, validated against the schema. */
export async function complete<T>(
  name: string,
  schema: z.ZodType<T>,
  jsonSchema: object,
  system: string,
  user: string,
  maxTokens = 6000,
  model = process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
): Promise<T> {
  const res = await fetch(OPENROUTER, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(100_000),
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_schema", json_schema: { name, strict: true, schema: jsonSchema } },
    }),
  });
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  // Some models wrap JSON in a code fence even with a schema.
  const text = (data.choices?.[0]?.message?.content ?? "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
  return schema.parse(JSON.parse(text));
}
