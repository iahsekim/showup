import type { Config } from "@netlify/functions"
export default async () => Response.json({ storage: "netlify", vapidPublicKey: Netlify.env.get("VAPID_PUBLIC_KEY") || "" }, { headers: { "cache-control": "no-store" } })
export const config: Config = { path: "/api/config", method: "GET" }
