import type { Config } from "@netlify/functions"
import { store, whoAmI, canRead, canWrite, unauthorized } from "../lib/auth.mts"

// GET ?coll=<path>[&since=ms]  -> {docs:[{id,data}], now}
// GET ?path=<path>             -> {data|null}
// PUT {path,data} | DELETE ?path=
export default async (req: Request) => {
  const uid = await whoAmI(req); if (!uid) return unauthorized()
  const kv = store("kv"), u = new URL(req.url)
  if (req.method === "GET") {
    const coll = u.searchParams.get("coll"), path = u.searchParams.get("path")
    if (path) {
      const c = path.slice(0, path.lastIndexOf("/")); if (!canRead(uid, c)) return Response.json({ error: "forbidden" }, { status: 403 })
      return Response.json({ data: (await kv.get(path, { type: "json" })) ?? null })
    }
    if (!coll || !canRead(uid, coll)) return Response.json({ error: "forbidden" }, { status: 403 })
    const { blobs } = await kv.list({ prefix: coll + "/" })
    const keys = blobs.map(b => b.key).filter(k => !k.slice(coll.length + 1).includes("/"))
    const docs: any[] = []
    for (let i = 0; i < keys.length; i += 25) {
      const part = await Promise.all(keys.slice(i, i + 25).map(async k => ({ id: k.slice(coll.length + 1), data: await kv.get(k, { type: "json" }) })))
      docs.push(...part.filter(d => d.data != null))
    }
    return Response.json({ docs, now: Date.now() }, { headers: { "cache-control": "no-store" } })
  }
  if (req.method === "PUT") {
    let b: any; try { b = await req.json() } catch { return Response.json({ error: "bad request" }, { status: 400 }) }
    const path = String(b?.path || ""); if (!canWrite(uid, path)) return Response.json({ error: "forbidden" }, { status: 403 })
    const s = JSON.stringify(b.data ?? null); if (s.length > 900_000) return Response.json({ error: "too large" }, { status: 413 })
    await kv.set(path, s)
    return Response.json({ ok: true })
  }
  if (req.method === "DELETE") {
    const path = u.searchParams.get("path") || ""; if (!canWrite(uid, path)) return Response.json({ error: "forbidden" }, { status: 403 })
    await kv.delete(path); return Response.json({ ok: true })
  }
  return new Response("method not allowed", { status: 405 })
}
export const config: Config = { path: "/api/kv" }
