/**
 * Session tokens.
 *
 * Kept apart from password hashing because middleware runs on the edge runtime,
 * where node:crypto is unavailable. Everything here uses Web Crypto via `jose`
 * so the same code works in middleware, route handlers and server components.
 */

import { SignJWT, jwtVerify } from "jose";
import { env, sessionSecret } from "@/lib/env";

export const SESSION_COOKIE = "scoretrust_session";

export interface SessionClaims {
  sub: string;
}

export async function createSessionToken(username: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(username)
    .setIssuedAt()
    .setIssuer("scoretrust")
    .setAudience("scoretrust")
    .setExpirationTime(`${env().SESSION_TTL_HOURS}h`)
    .sign(sessionSecret());
}

export async function readSessionToken(
  token: string | undefined,
): Promise<SessionClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), {
      issuer: "scoretrust",
      audience: "scoretrust",
    });
    return typeof payload.sub === "string" ? { sub: payload.sub } : null;
  } catch {
    // An expired or tampered token is simply "not signed in".
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env().NODE_ENV === "production",
    path: "/",
    maxAge: env().SESSION_TTL_HOURS * 3600,
  };
}
