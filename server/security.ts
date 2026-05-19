import type { NextFunction, Request, Response } from "express";
import crypto from "crypto";
import path from "path";

export const AUTH_COOKIE_NAME = "questarr_auth";
export const CSRF_COOKIE_NAME = "questarr_csrf";

const SECRET_KEY_PATTERN =
  /(api[_-]?key|apikey|authorization|bearer|client[_-]?secret|cookie|csrf|jwt|password|secret|token|webhook)/i;

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  return cookieHeader.split(";").reduce<Record<string, string>>((cookies, part) => {
    const [rawName, ...rawValue] = part.trim().split("=");
    if (!rawName) return cookies;
    cookies[rawName] = decodeURIComponent(rawValue.join("=") || "");
    return cookies;
  }, {});
}

export function getCookie(req: Request, name: string): string | undefined {
  return parseCookies(req.headers.cookie)[name];
}

function createCsrfToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function cookieOptions(req: Request, httpOnly: boolean) {
  return {
    httpOnly,
    sameSite: "lax" as const,
    secure: req.secure || req.headers["x-forwarded-proto"] === "https",
    path: "/",
  };
}

export function setAuthCookies(req: Request, res: Response, token: string): void {
  const csrfToken = createCsrfToken();
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...cookieOptions(req, true),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...cookieOptions(req, false),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(req: Request, res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, cookieOptions(req, true));
  res.clearCookie(CSRF_COOKIE_NAME, cookieOptions(req, false));
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) {
    next();
    return;
  }

  if (req.authSource !== "cookie") {
    next();
    return;
  }

  const cookieToken = getCookie(req, CSRF_COOKIE_NAME);
  const headerToken = req.header("x-csrf-token");
  if (cookieToken && headerToken && cookieToken === headerToken) {
    next();
    return;
  }

  const origin = req.header("origin") || req.header("referer");
  const host = req.header("host");
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host === host) {
        next();
        return;
      }
    } catch {
      // Fall through to rejection.
    }
  }

  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    res.status(403).json({ error: "CSRF validation failed" });
    return;
  }

  next();
}

export function redactSecretText(value: string): string {
  return value
    .replace(
      /\b(apikey|api[_-]?key|token|password|secret)["']?\s*[:=]\s*([^"',\s&]+)/gi,
      "$1=[redacted]"
    )
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[redacted]")
    .replace(
      /https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/[^\s"'<>]+/gi,
      "[redacted-discord-webhook]"
    );
}

export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[Redacted: depth limit]";
  if (value == null) return value;
  if (typeof value === "string") return redactSecretText(value);
  if (typeof value !== "object") return value;
  if (value instanceof Error) {
    return { name: value.name, message: redactSecretText(value.message) };
  }
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, depth + 1));

  const redacted: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    redacted[key] = SECRET_KEY_PATTERN.test(key) ? "[redacted]" : redactSecrets(entry, depth + 1);
  }
  return redacted;
}

export function isPathInside(parent: string, child: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return (
    relative === "" || (!!relative && !relative.startsWith("..") && !path.isAbsolute(relative))
  );
}
