const COOKIE = "session";
const MAX_AGE_S = 180 * 24 * 60 * 60;
const encoder = new TextEncoder();

async function hmac(key: string, message: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares two equal-length digests without leaking where they differ. */
function sameDigest(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function passphraseMatches(given: string, secret: string): Promise<boolean> {
  return sameDigest(await hmac(secret, given), await hmac(secret, secret));
}

/** The cookie is "expiry.signature", signed with the passphrase, so changing it signs every device out. */
export async function createSessionCookie(secret: string, now = Date.now()): Promise<string> {
  const expires = String(now + MAX_AGE_S * 1000);
  const signature = await hmac(secret, `session:${expires}`);
  return `${COOKIE}=${expires}.${signature}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; Secure; SameSite=Strict`;
}

export async function hasSession(request: Request, secret: string, now = Date.now()): Promise<boolean> {
  const cookies = request.headers.get("Cookie") ?? "";
  const match = cookies.match(/(?:^|;\s*)session=(\d+)\.([0-9a-f]{64})(?:;|$)/);
  if (!match || Number(match[1]) <= now) return false;
  return sameDigest(match[2], await hmac(secret, `session:${match[1]}`));
}
