/**
 * Minimal .env loader for CLI scripts.
 *
 * Next.js loads .env.local itself when serving the app; scripts run outside
 * that, so they call this first. Kept dependency-free — it handles the subset
 * of the format this project uses and nothing more.
 *
 * Values already present in the real environment always win, so CI secrets are
 * never overwritten by a file left in the working tree.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export function loadEnvFiles(files: string[] = [".env.local", ".env"]): void {
  for (const file of files) {
    const full = path.join(process.cwd(), file);
    if (!existsSync(full)) continue;

    for (const line of readFileSync(full, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith("#")) continue;

      const separator = trimmed.indexOf("=");
      if (separator === -1) continue;

      const key = trimmed.slice(0, separator).trim();
      if (key === "" || key in process.env) continue;

      let value = trimmed.slice(separator + 1).trim();
      const quoted =
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"));
      if (quoted && value.length >= 2) value = value.slice(1, -1);

      process.env[key] = value;
    }
  }
}
