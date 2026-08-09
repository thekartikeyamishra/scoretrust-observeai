/**
 * Generate production credentials.
 *
 *   npm run reset -- --password "your-password"
 *   npm run reset -- --secrets-only
 *
 * Prints values to paste into .env.local. Nothing is written to disk, so a
 * secret never lands in a file by accident.
 */

import { randomBytes } from "node:crypto";
import { loadEnvFiles } from "./load-env";
import { hashPassword } from "@/lib/auth";

async function main(): Promise<void> {
  loadEnvFiles();

  const args = process.argv.slice(2);
  const passwordIndex = args.indexOf("--password");
  const password = passwordIndex >= 0 ? args[passwordIndex + 1] : undefined;
  const secretsOnly = args.includes("--secrets-only");

  if (!password && !secretsOnly) {
    console.error('Usage: npm run reset -- --password "your-password"');
    console.error("       npm run reset -- --secrets-only");
    process.exitCode = 1;
    return;
  }

  console.log("");
  console.log("Add these to .env.local:");
  console.log("");

  if (password) {
    try {
      console.log(`AUTH_PASSWORD_HASH=${await hashPassword(password)}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Could not hash the password.");
      process.exitCode = 1;
      return;
    }
  }

  console.log(`SESSION_SECRET=${randomBytes(48).toString("base64")}`);
  console.log(`OBSERVE_WEBHOOK_SECRET=${randomBytes(32).toString("hex")}`);
  console.log("");
  console.log("The webhook secret must also be set on the Observe.AI side.");
  console.log("");
}

void main();
