import type { CookieOptions, Response } from 'express';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE_PATH,
} from './auth.constants';

export function authCookieBaseOptions(isProduction: boolean): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: isProduction };
}

/**
 * access/refresh 쿠키를 지운다. 로그아웃과 회원 탈퇴가 같이 쓴다.
 * clearCookie는 설정할 때와 같은 path로 불러야 브라우저가 지우므로 refresh는 path를 맞춘다.
 */
export function clearAuthCookies(res: Response, isProduction: boolean) {
  const base = authCookieBaseOptions(isProduction);
  res.clearCookie(ACCESS_TOKEN_COOKIE, base);
  res.clearCookie(REFRESH_TOKEN_COOKIE, {
    ...base,
    path: REFRESH_TOKEN_COOKIE_PATH,
  });
}
