import type { Config, Context } from "@netlify/functions"
import { randomUUID } from "node:crypto"
import { store, whoAmI, unauthorized } from "../lib/auth.mts"

// POST (image body) -> {id}; GET /api/photo/<uid>/<file> -> image; DELETE /api/photo/<uid>/<file>
export default async (req: Request, ctx: Context) => {
  const photos = store("photos")
  if (req.method === "GET") {
    const id = ctx.params.uid + "/" + ctx.params.file
    const r = await photos.getWithMetadata(id, { type: "arrayBuffer" })
    if (!r) return new Response("not found", { status: 404 })
    return new Response(r.data, { headers: { "content-type": String(r.metadata?.type || "image/jpeg"), "cache-control": "public, max-age=31536000, immutable" } })
  }
  const uid = await whoAmI(req); if (!uid) return unauthorized()
  if (req.method === "POST") {
    const type = req.headers.get("content-type") || "image/jpeg"
    if (!type.startsWith("image/")) return Response.json({ error: "images only" }, { status: 400 })
    const buf = await req.arrayBuffer(); if (buf.byteLength > 8_000_000) return Response.json({ error: "too large" }, { status: 413 })
    const id = `${uid}/${randomUUID()}.jpg`
    await photos.set(id, buf, { metadata: { type, owner: uid } })
    return Response.json({ id, url: "/api/photo/" + id, sizeBytes: buf.byteLength })
  }
  if (req.method === "DELETE") {
    if (ctx.params.uid !== uid) return Response.json({ error: "forbidden" }, { status: 403 })
    await photos.delete(uid + "/" + ctx.params.file); return Response.json({ ok: true })
  }
  return new Response("method not allowed", { status: 405 })
}
export const config: Config = { path: ["/api/photo", "/api/photo/:uid/:file"] }
