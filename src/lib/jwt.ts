// Signing the short-lived tokens the store APIs ask for: App Store Connect
// takes an ES256 JWT made with the team's .p8 key, Google an RS256 JWT made
// with a service account's key, exchanged for an access token. Server only in
// use (src/lib/backoffice/stores.ts); kept apart so the tests can check it.

import { createSign } from "node:crypto"

export const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")

// A signed JWT. ES256 needs the raw (r, s) form, not DER.
export function signJwt(header: object, payload: object, pem: string, alg: "ES256" | "RS256"): string {
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`
  const signer = createSign("SHA256")
  signer.update(input)
  const sig = alg === "ES256" ? signer.sign({ key: pem, dsaEncoding: "ieee-p1363" }) : signer.sign(pem)
  return `${input}.${b64url(sig)}`
}

// A .p8 pasted into an environment variable often loses its line breaks.
export function normalisePem(raw: string): string {
  const v = raw.trim().replace(/\\n/g, "\n")
  if (v.includes("\n")) return v
  const m = v.match(/^(-----BEGIN [A-Z ]+-----)(.+)(-----END [A-Z ]+-----)$/)
  return m ? `${m[1]}\n${m[2].replace(/\s+/g, "").match(/.{1,64}/g)!.join("\n")}\n${m[3]}` : v
}

