import type { Config } from "@netlify/functions"
import { createHash } from "node:crypto"
import { store, whoAmI, unauthorized } from "../lib/auth.mts"
// POST {action:"save", sub, tz, times} | {action:"delete", endpoint}
export default async (req: Request) => {
  const uid = await whoAmI(req); if (!uid) return unauthorized()
  const b: any = await req.json().catch(() => ({}))
  const ep = String(b.sub?.endpoint || b.endpoint || ""); if (!ep.startsWith("https://")) return Response.json({ error: "bad request" }, { status: 400 })
  const key = createHash("sha256").update(ep).digest("hex"), subs = store("push")
  if (b.action === "delete") { await subs.delete(key); return Response.json({ ok: true }) }
  const times = (Array.isArray(b.times) ? b.times : []).filter((t: string) => /^\d{2}:\d{2}$/.test(t)).slice(0, 4)
  await subs.setJSON(key, { owner: uid, sub: b.sub, tz: String(b.tz || "America/Denver"), times })
  return Response.json({ ok: true })
}
export const config: Config = { path: "/api/pushsub", method: "POST" }
