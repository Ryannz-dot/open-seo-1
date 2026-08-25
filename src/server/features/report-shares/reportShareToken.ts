import { sha256Hex } from "@/server/lib/audit/ids";
import { getRequiredEnvValue } from "@/server/lib/runtime-env";

const TOKEN_RANDOM_BYTES = 32;
const TOKEN_SEPARATOR = ".";

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function signReportSharePayload(
  secret: string,
  sectionsJson: string,
  expiresAt: string,
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(
    await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(`${sectionsJson}|${expiresAt}`),
    ),
  );
}

export function canonicalizeReportShareSections(
  sections: readonly string[],
): string {
  return JSON.stringify([...sections].toSorted());
}

export async function createReportShareToken(
  sectionsJson: string,
  expiresAt: string,
): Promise<{
  token: string;
  tokenHash: string;
}> {
  const randomPart = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(TOKEN_RANDOM_BYTES)));
  const secret = await getRequiredEnvValue("BETTER_AUTH_SECRET");
  const signature = await signReportSharePayload(secret, sectionsJson, expiresAt);
  const token = `${randomPart}${TOKEN_SEPARATOR}${signature}`;
  const tokenHash = await sha256Hex(randomPart);
  return { token, tokenHash };
}

export async function parseAndVerifyReportShareToken(
  token: string,
  sectionsJson: string,
  expiresAt: string,
): Promise<{ tokenHash: string } | null> {
  const separatorIndex = token.indexOf(TOKEN_SEPARATOR);
  if (separatorIndex <= 0) return null;

  const randomPart = token.slice(0, separatorIndex);
  const signature = token.slice(separatorIndex + 1);
  if (!randomPart || !signature) return null;

  const secret = await getRequiredEnvValue("BETTER_AUTH_SECRET");
  const expected = await signReportSharePayload(secret, sectionsJson, expiresAt);
  if (signature !== expected) return null;

  return { tokenHash: await sha256Hex(randomPart) };
}
