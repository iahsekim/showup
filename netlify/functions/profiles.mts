import type { Config } from "@netlify/functions"
import { store, whoAmI, unauthorized } from "../lib/auth.mts"
export default async (req: Request) => {
  const uid = await whoAmI(req); if (!uid) return unauthorized()
  const ids = (new URL(req.url).searchParams.get("ids") || "").split(",").filter(Boolean).slice(0, 100)
  const p = store("profiles"), out: Record<string, any> = {}
  await Promise.all(ids.map(async id => { const v: any = await p.get(id, { type: "json" }); out[id] = { id, name: v?.name || "" } }))
  return Response.json(out)
}
export const config: Config = { path: "/api/profiles", method: "GET" }
