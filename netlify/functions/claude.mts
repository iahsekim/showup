import type { Config } from "@netlify/functions"
import Anthropic from "@anthropic-ai/sdk"
import { whoAmI, unauthorized } from "../lib/auth.mts"

// Claude proxy for the app. Signed-in users only. Uses Netlify AI Gateway credentials.
const MODELS: Record<string, string[]> = {
  quick: ["claude-haiku-5-5", "claude-sonnet-5-5"],
  default: ["claude-sonnet-5-5", "claude-haiku-5-5"],
  complex: ["claude-opus-5-5", "claude-sonnet-5-5"],
}

export default async (req: Request) => {
  if (!(await whoAmI(req))) return unauthorized()

  let body: any
  try { body = await req.json() } catch { return Response.json({ error: "bad request" }, { status: 400 }) }
  const { input, images = [], tier = "default", json = false } = body || {}
  if (!input) return Response.json({ error: "no input" }, { status: 400 })

  const imageBlocks = (Array.isArray(images) ? images : []).slice(0, 3).map((d: string) => {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(String(d))
    return m ? { type: "image" as const, source: { type: "base64" as const, media_type: m[1] as any, data: m[2] } } : null
  }).filter(Boolean) as any[]

  let messages: any[]
  if (Array.isArray(input)) {
    messages = input.map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content ?? "") }))
    if (imageBlocks.length) {
      const last = messages[messages.length - 1]
      last.content = [...imageBlocks, { type: "text", text: String(last.content) }]
    }
  } else {
    messages = [{ role: "user", content: [...imageBlocks, { type: "text", text: String(input) }] }]
  }

  const client = new Anthropic()
  const system = json ? "Reply with only valid JSON. No prose, no code fences." : undefined
  let lastErr: any
  for (const model of MODELS[tier] || MODELS.default) {
    try {
      const r = await client.messages.create({ model, max_tokens: 1500, system, messages })
      const text = r.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("")
      return Response.json({ text, model })
    } catch (e: any) {
      lastErr = e
      if (e?.status === 429) return Response.json({ error: "rate_limited" }, { status: 429 })
      if (e?.status && e.status !== 404 && e.status !== 400) break
    }
  }
  return Response.json({ error: String(lastErr?.message || lastErr || "failed") }, { status: 502 })
}

export const config: Config = {
  path: "/api/claude",
  method: "POST",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] },
}
