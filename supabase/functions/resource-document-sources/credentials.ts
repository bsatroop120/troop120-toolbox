export type GoogleServiceAccount = {
  type: "service_account";
  client_email: string;
  private_key: string;
  token_uri?: string;
  [key: string]: unknown;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function parseServiceAccountJson(value: unknown): GoogleServiceAccount {
  if (typeof value !== "string" || value.length > 32_768) {
    throw new Error("Invalid credential file");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Invalid credential file");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid credential file");
  }
  const account = parsed as Record<string, unknown>;
  if (
    account.type !== "service_account" ||
    typeof account.client_email !== "string" ||
    !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/i.test(
      account.client_email,
    ) ||
    typeof account.private_key !== "string"
  ) throw new Error("Invalid credential file");
  const privateKey = account.private_key.replace(/\\n/g, "\n");
  if (
    !privateKey.startsWith("-----BEGIN PRIVATE KEY-----") ||
    !privateKey.trimEnd().endsWith("-----END PRIVATE KEY-----")
  ) throw new Error("Invalid credential file");
  if (
    account.token_uri !== undefined &&
    account.token_uri !== "https://oauth2.googleapis.com/token"
  ) throw new Error("Invalid credential file");
  return { ...account, private_key: privateKey } as GoogleServiceAccount;
}

function keyBytes(secret: string): ArrayBuffer {
  let raw: string;
  try {
    raw = atob(secret);
  } catch {
    throw new Error("Drive credential encryption is not configured");
  }
  if (raw.length !== 32) {
    throw new Error("Drive credential encryption is not configured");
  }
  const bytes = new ArrayBuffer(32);
  const view = new DataView(bytes);
  for (let index = 0; index < raw.length; index++) {
    view.setUint8(index, raw.charCodeAt(index));
  }
  return bytes;
}

export async function encryptServiceAccount(
  account: GoogleServiceAccount,
  secret: string,
): Promise<{ ciphertext: string; iv: string }> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes(secret),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(JSON.stringify(account)),
  );
  return {
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(ciphertext))),
    iv: btoa(String.fromCharCode(...iv)),
  };
}

export async function decryptServiceAccount(
  ciphertext: string,
  ivText: string,
  secret: string,
): Promise<GoogleServiceAccount> {
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      keyBytes(secret),
      "AES-GCM",
      false,
      ["decrypt"],
    );
    const iv = Uint8Array.from(atob(ivText), (char) => char.charCodeAt(0));
    if (iv.byteLength !== 12) throw new Error();
    const data = Uint8Array.from(
      atob(ciphertext),
      (char) => char.charCodeAt(0),
    );
    return parseServiceAccountJson(
      decoder.decode(
        await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data),
      ),
    );
  } catch {
    throw new Error("Stored Drive credential is unavailable");
  }
}
