import { getStore } from "@netlify/blobs"
import { scryptSync, randomBytes, timingSafeEqual, createHash } from "node:crypto"

export const store = (name: string) => getStore({ name, consistency: "strong" })
export const SHARED = ["wk", "cown", "cmem"]

export const hashPw = (pw: string, salt = randomBytes(16).toString("hex")) =>
  ({ salt, hash: scryptSync(pw, salt, 32).toString("hex") })
export const checkPw = (pw: string, salt: string, hash: string) =>
  timingSafeEqual(scryptSync(pw, salt, 32), Buffer.from(hash, "hex"))
const tkey = (t: string) => createHash("sha256").update(t).digest("hex")

export async function newSession(uid: string) {
  const token = randomBytes(32).toString("base64url")
  await store("sessions").setJSON(tkey(token), { uid, created: Date.now() })
  return token
}
export async function dropSession(token: string) { await store("sessions").delete(tkey(token)) }

// Returns the signed-in user id, or null.
export async function whoAmI(req: Request): Promise<string | null> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")
  if (!token || token.length < 20) return null
  const s: any = await store("sessions").get(tkey(token), { type: "json" })
  return s?.uid || null
}

// Path rules: private data/users/<uid>/<doc>; shared wk|cown|cmem/<uid> (anyone signed in reads, only owner writes).
export function canRead(uid: string, coll: string) {
  return coll === "data/users/" + uid || SHARED.includes(coll)
}
export function canWrite(uid: string, path: string) {
  const i = path.lastIndexOf("/"), coll = path.slice(0, i), id = path.slice(i + 1)
  if (!/^[A-Za-z0-9_.-]{1,120}$/.test(id)) return false
  if (coll === "data/users/" + uid) return true
  return SHARED.includes(coll) && id === uid
}
export const unauthorized = () => Response.json({ error: "sign in first" }, { status: 401 })
