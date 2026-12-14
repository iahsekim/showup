import type { Config } from "@netlify/functions"
import { randomUUID } from "node:crypto"
import { store, hashPw, checkPw, newSession, dropSession, whoAmI } from "../lib/auth.mts"

// POST {action:"signup"|"login"|"logout"|"me", name, password}
export default async (req: Request) => {
  let b: any = {}
  try { b = await req.json() } catch {}
  const users = store("users")
  if (b.action === "me") {
    const uid = await whoAmI(req); if (!uid) return Response.json({ error: "sign in first" }, { status: 401 })
    const p: any = await store("profiles").get(uid, { type: "json" })
    return Response.json({ uid, name: p?.name || "" })
  }
  if (b.action === "logout") {
    const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""); if (t) await dropSession(t)
    return Response.json({ ok: true })
  }
  const name = String(b.name || "").trim().slice(0, 30), pw = String(b.password || "")
  const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  if (!key) return Response.json({ error: "Enter a name." }, { status: 400 })
  if (pw.length < 6) return Response.json({ error: "Password needs at least 6 characters." }, { status: 400 })
  const existing: any = await users.get(key, { type: "json" })
  if (b.action === "signup") {
    if (existing) return Response.json({ error: "That name is taken. Sign in, or pick another name." }, { status: 409 })
    const uid = randomUUID(), { salt, hash } = hashPw(pw)
    await users.setJSON(key, { uid, name, salt, hash, created: Date.now() })
    await store("profiles").setJSON(uid, { name })
    return Response.json({ token: await newSession(uid), uid, name })
  }
  if (b.action === "login") {
    if (!existing || !checkPw(pw, existing.salt, existing.hash)) {
      await new Promise(r => setTimeout(r, 600))
      return Response.json({ error: "Name or password is wrong." }, { status: 401 })
    }
    return Response.json({ token: await newSession(existing.uid), uid: existing.uid, name: existing.name })
  }
  return Response.json({ error: "bad request" }, { status: 400 })
}
export const config: Config = { path: "/api/auth", method: "POST", rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] } }
