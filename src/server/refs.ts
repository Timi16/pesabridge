import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32

export function newReference(): string {
  return "PB-" + [...randomBytes(10)].map((b) => ALPHABET[b & 31]).join("");
}
export const REFERENCE = /^PB-[0-9A-HJKMNP-TV-Z]{10}$/;
export const normaliseMemo = (memo: string) => memo.trim().toUpperCase();
export const newId = () => randomUUID();
export const newToken = () => randomBytes(24).toString("base64url");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

/** Returns 2547XXXXXXXX or 2541XXXXXXXX, or null. */
export function normalisePhone(input: string): string | null {
  const d = input.replace(/[\s()-]/g, "").replace(/^\+/, "");
  const m = /^(?:254|0)?([17]\d{8})$/.exec(d);
  return m ? `254${m[1]}` : null;
}
export const maskPhone = (p: string) => `0${p.slice(3, 6)} ••• ${p.slice(-3)}`;
