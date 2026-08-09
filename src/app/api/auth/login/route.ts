import { NextResponse } from "next/server";
import { z } from "zod";
import { checkCredentials } from "@/lib/auth";
import { log } from "@/lib/logger";
import { clientKey, rateLimit } from "@/lib/ratelimit";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/session";

export const runtime = "nodejs";

const bodySchema = z.object({
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(400),
});

export async function POST(request: Request) {
  // Ten attempts per fifteen minutes blunts credential stuffing without
  // locking out somebody who mistyped their password twice.
  const limit = rateLimit(clientKey(request, "login"), 10, 15 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a username and password." }, { status: 400 });
  }

  const valid = await checkCredentials(parsed.data.username, parsed.data.password);
  if (!valid) {
    log.warn("Rejected sign-in", { remaining: limit.remaining });
    // One message for both failure modes, so a wrong username is
    // indistinguishable from a wrong password.
    return NextResponse.json({ error: "Those details did not match." }, { status: 401 });
  }

  const token = await createSessionToken(parsed.data.username);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());

  log.info("Signed in");
  return response;
}
