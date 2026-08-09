/**
 * Passwords.
 *
 * One operator account, hashed with scrypt from node:crypto — no native module
 * to compile on Windows, no identity provider to stand up. This tool reads QA
 * data; it does not need more than a lock on the door.
 *
 * Session tokens live in `session.ts` because middleware cannot load
 * node:crypto.
 */

import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { env } from "@/lib/env";

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

/** Development fallback, accepted only when no hash is configured. */
export const DEV_DEFAULT_PASSWORD = "scoretrust-dev";

/**
 * Encodes as `scrypt.<salt-hex>.<hash-hex>`.
 *
 * The separator is a dot rather than the conventional dollar sign because this
 * value is stored in a .env file, and dotenv performs variable expansion — a
 * `$` would silently swallow the rest of the hash and turn every sign-in into a
 * failure with no error to explain it.
 */
export async function hashPassword(password: string): Promise<string> {
  if (password.length < 8) throw new Error("Password must be at least 8 characters.");
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt.${salt.toString("hex")}.${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(".");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;

  const saltHex = parts[1];
  const hashHex = parts[2];
  if (!saltHex || !hashHex || !/^[0-9a-f]+$/i.test(hashHex)) return false;

  const expected = Buffer.from(hashHex, "hex");
  if (expected.length !== KEY_LENGTH) return false;

  const derived = await scrypt(password, Buffer.from(saltHex, "hex"), KEY_LENGTH);
  return timingSafeEqual(derived, expected);
}

export async function checkCredentials(username: string, password: string): Promise<boolean> {
  const config = env();

  // Constant-time comparison so a wrong username cannot be distinguished
  // from a wrong password by response timing.
  const provided = Buffer.from(username);
  const expected = Buffer.from(config.AUTH_USERNAME);
  const usernameMatches =
    provided.length === expected.length && timingSafeEqual(provided, expected);

  const passwordMatches = config.AUTH_PASSWORD_HASH
    ? await verifyPassword(password, config.AUTH_PASSWORD_HASH)
    : password === DEV_DEFAULT_PASSWORD;

  return usernameMatches && passwordMatches;
}
