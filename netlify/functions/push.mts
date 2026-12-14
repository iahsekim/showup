import type { Config } from "@netlify/functions"
import webpush from "web-push"
import { store } from "../lib/auth.mts"

// Every 15 min: for each subscription, if a chosen time just passed and no workout is logged today, send one plain notice.
export default async () => {
  const pub = Netlify.env.get("VAPID_PUBLIC_KEY"), priv = Netlify.env.get("VAPID_PRIVATE_KEY")
  if (!pub || !priv) return
  webpush.setVapidDetails("mailto:noreply@showup-mike.netlify.app", pub, priv)
  const subs = store("push"), kv = store("kv"), now = new Date()
  const { blobs } = await subs.list()
  for (const { key } of blobs) {
    const s: any = await subs.get(key, { type: "json" }); if (!s?.sub) continue
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: s.tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map(p => [p.type, p.value]))
    const mins = +parts.hour * 60 + +parts.minute, date = `${parts.year}-${parts.month}-${parts.day}`
    const due = (s.times || []).some((t: string) => { const [h, m] = t.split(":").map(Number), d = mins - (h * 60 + m); return d >= 0 && d < 15 })
    if (!due) continue
    const day: any = await kv.get(`data/users/${s.owner}/d-${date}`, { type: "json" })
    if ((day?.sessions || []).some((x: any) => x.done)) continue
    try { await webpush.sendNotification(s.sub, JSON.stringify({ title: "Show Up", body: "No workout logged yet today.", url: "/#train" })) }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await subs.delete(key) }
  }
}
export const config: Config = { schedule: "*/15 * * * *" }
