import { NextResponse } from "next/server";
import { NFL_TEAMS } from "@/lib/nfl-teams";

// Official 32 NFL team allowlist (IDs & abbreviations) to prevent SSRF / path traversal
const TEAM_LOOKUP = new Map<
  string,
  { id: string; abbreviation: string; fullName: string }
>();

for (const team of NFL_TEAMS) {
  const entry = {
    id: team.id.toLowerCase(),
    abbreviation: team.abbreviation.toUpperCase(),
    fullName: `${team.city} ${team.name}`,
  };
  TEAM_LOOKUP.set(team.id.toLowerCase(), entry);
  TEAM_LOOKUP.set(team.abbreviation.toLowerCase(), entry);
}
// Common ESPN alias for Washington Commanders
const wsh = TEAM_LOOKUP.get("wsh");
if (wsh) TEAM_LOOKUP.set("was", wsh);

export function resolveValidTeam(raw: string | null | undefined) {
  if (!raw) return null;
  const cleaned = String(raw).trim().toLowerCase();
  if (!/^[a-z]{2,4}$/.test(cleaned)) return null;
  return TEAM_LOOKUP.get(cleaned) || null;
}

export function isValidTeamId(raw: string | null | undefined): boolean {
  return resolveValidTeam(raw) !== null;
}

export function isValidEspnId(id: string | null | undefined): boolean {
  if (!id) return false;
  return /^\d{1,10}$/.test(String(id).trim());
}

export function sanitizeText(input: unknown, maxLength: number): string {
  if (typeof input !== "string") return "";
  return input
    // Strip ASCII control characters except newline/tab
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * Only allow safe HTTP(S) external URLs — blocks javascript:, data:, vbscript: XSS vectors.
 */
export function safeExternalUrl(raw: unknown, fallback = "#"): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Allow safe root-relative paths like "/logo.svg" (block protocol-relative "//evil.com")
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
      return trimmed;
    }
  }
  return fallback;
}

/**
 * Safely parse a JSON request body with a strict byte-size limit to prevent DoS / memory abuse.
 */
export async function readJsonBodyWithLimit<T = Record<string, any>>(
  req: Request,
  maxBytes = 16384
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Request payload too large" },
        { status: 413 }
      ),
    };
  }

  try {
    const text = await req.text();
    if (text.length > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Request payload too large" },
          { status: 413 }
        ),
      };
    }
    if (!text.trim()) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Empty request body" },
          { status: 400 }
        ),
      };
    }
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Invalid JSON payload" },
          { status: 400 }
        ),
      };
    }
    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Malformed JSON payload" },
        { status: 400 }
      ),
    };
  }
}

// In-memory sliding-window per-IP rate limiter (bounded map to prevent memory exhaustion)
interface RateBucket {
  count: number;
  resetAt: number;
}

const RATE_STORE = new Map<string, RateBucket>();
const MAX_STORE_ENTRIES = 5000;

export function getClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "unknown";
}

export function checkRateLimit(
  req: Request,
  bucketName: string,
  maxRequests: number,
  windowMs = 60_000
): NextResponse | null {
  const now = Date.now();
  const ip = getClientIp(req);
  const key = `${bucketName}:${ip}`;

  // Periodic eviction to prevent unbounded memory growth under DDoS
  if (RATE_STORE.size > MAX_STORE_ENTRIES) {
    RATE_STORE.forEach((v, k) => {
      if (v.resetAt <= now) RATE_STORE.delete(k);
    });
    if (RATE_STORE.size > MAX_STORE_ENTRIES) {
      RATE_STORE.clear();
    }
  }

  const existing = RATE_STORE.get(key);
  if (!existing || existing.resetAt <= now) {
    RATE_STORE.set(key, { count: 1, resetAt: now + windowMs });
    return null;
  }

  existing.count += 1;
  if (existing.count > maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return NextResponse.json(
      { error: "Too many requests. Please slow down and try again shortly." },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSec),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  return null;
}
