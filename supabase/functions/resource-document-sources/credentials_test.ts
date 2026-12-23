import {
  decryptServiceAccount,
  encryptServiceAccount,
  parseServiceAccountJson,
} from "./credentials.ts";

const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const json = JSON.stringify({
  type: "service_account",
  client_email: "drive-unit@unit-project.iam.gserviceaccount.com",
  private_key:
    "-----BEGIN PRIVATE KEY-----\\nfixture\\n-----END PRIVATE KEY-----",
  token_uri: "https://oauth2.googleapis.com/token",
});

Deno.test("credential parser accepts a service account and normalizes escaped PEM newlines", () => {
  const account = parseServiceAccountJson(json);
  if (
    account.private_key.includes("\\n") || !account.private_key.includes("\n")
  ) throw new Error("PEM line endings were not normalized");
});

Deno.test("credential parser rejects user-controlled or malformed account shapes", () => {
  for (
    const invalid of [
      "not json",
      JSON.stringify({ ...JSON.parse(json), type: "authorized_user" }),
      JSON.stringify({
        ...JSON.parse(json),
        client_email: "attacker@example.com",
      }),
      JSON.stringify({ ...JSON.parse(json), private_key: "plaintext" }),
      JSON.stringify({
        ...JSON.parse(json),
        token_uri: "http://127.0.0.1/token",
      }),
    ]
  ) {
    let rejected = false;
    try {
      parseServiceAccountJson(invalid);
    } catch {
      rejected = true;
    }
    if (!rejected) throw new Error("Invalid service account was accepted");
  }
});

Deno.test("credential encryption hides plaintext and round-trips using AES-GCM", async () => {
  const account = parseServiceAccountJson(json);
  const encrypted = await encryptServiceAccount(account, key);
  if (
    encrypted.ciphertext.includes(account.client_email) ||
    encrypted.ciphertext.includes("PRIVATE KEY")
  ) throw new Error("Plaintext credential leaked");
  const restored = await decryptServiceAccount(
    encrypted.ciphertext,
    encrypted.iv,
    key,
  );
  if (
    restored.client_email !== account.client_email ||
    restored.private_key !== account.private_key
  ) throw new Error("Credential round-trip failed");
});

Deno.test("credential encryption rejects tampering and wrong keys", async () => {
  const encrypted = await encryptServiceAccount(
    parseServiceAccountJson(json),
    key,
  );
  let rejected = false;
  try {
    await decryptServiceAccount(
      encrypted.ciphertext.slice(0, -4) + "AAAA",
      encrypted.iv,
      key,
    );
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("Tampered credential was accepted");
  rejected = false;
  try {
    await decryptServiceAccount(
      encrypted.ciphertext,
      encrypted.iv,
      btoa(String.fromCharCode(...new Uint8Array(32).fill(8))),
    );
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("Credential decrypted with a wrong key");
});

Deno.test("credential encryption requires a 256-bit secret key", async () => {
  let rejected = false;
  try {
    await encryptServiceAccount(parseServiceAccountJson(json), btoa("short"));
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("Weak encryption key was accepted");
});
