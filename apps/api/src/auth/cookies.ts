import type { CookieOptions, Request, Response } from 'express';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ApiEnv } from '../config/env';
import { randomToken, sha256Hex, safeEqualHex } from '../security/crypto';

export const REFRESH_COOKIE = 'yn_rt';
export const CSRF_COOKIE = 'yn_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const base = (env: ApiEnv): CookieOptions => ({
  secure: env.COOKIE_SECURE, sameSite: 'strict', ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
});

/**
 * Jeton de rafraîchissement : cookie httpOnly limité aux routes /v1/auth (illisible par JavaScript).
 * Jeton CSRF : cookie lisible + en-tête X-CSRF-Token identique exigé (double soumission).
 */
export function setAuthCookies(res: Response, env: ApiEnv, refreshToken: string, expires: Date) {
  res.cookie(REFRESH_COOKIE, refreshToken, { ...base(env), httpOnly: true, path: '/v1/auth', expires });
  res.cookie(CSRF_COOKIE, randomToken(24), { ...base(env), httpOnly: false, path: '/', expires });
}

export function clearAuthCookies(res: Response, env: ApiEnv) {
  res.clearCookie(REFRESH_COOKIE, { ...base(env), httpOnly: true, path: '/v1/auth' });
  res.clearCookie(CSRF_COOKIE, { ...base(env), path: '/' });
}

/** Lit le jeton de rafraîchissement depuis le cookie, après contrôle CSRF. */
export function readRefreshCookie(req: Request): string {
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  const token = cookies[REFRESH_COOKIE];
  if (!token) throw new UnauthorizedException({ code: 'SESSION_INVALID', message: 'Session expirée. Veuillez vous reconnecter.' });
  const csrfCookie = cookies[CSRF_COOKIE];
  const csrfHeader = req.header(CSRF_HEADER);
  if (!csrfCookie || !csrfHeader || !safeEqualHex(sha256Hex(csrfCookie), sha256Hex(csrfHeader))) {
    throw new ForbiddenException({ code: 'CSRF_INVALID', message: 'Requête refusée (protection CSRF)' });
  }
  return token;
}
