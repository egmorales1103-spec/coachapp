import type { IncomingMessage } from 'node:http';
import { isToken } from './secrets';

const CONNECTION_SCHEME = 'http:';
const COOKIE_NAME = 'coachdesk_sesion';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function hostName(host: string): string | null {
  const url = `${CONNECTION_SCHEME}//${host}`;
  return URL.canParse(url) ? new URL(url).hostname : null;
}

export function needsSecureCookie(request: IncomingMessage, allowsPlainHttp: boolean): boolean {
  if (allowsPlainHttp) return false;
  const host = hostName(request.headers.host ?? '');
  return host === null || !LOOPBACK_HOSTS.has(host);
}

export function sessionCookie(token: string, maxAgeSeconds: number, isSecure: boolean): string {
  const attributes = [
    `${COOKIE_NAME}=${token}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    'SameSite=Strict',
  ];
  return [...attributes, ...(isSecure ? ['Secure'] : [])].join('; ');
}

export const expiredCookie = (isSecure: boolean): string => sessionCookie('', 0, isSecure);

export function readSessionToken(request: IncomingMessage): string | null {
  const tokens = (request.headers.cookie ?? '')
    .split(';')
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(`${COOKIE_NAME}=`))
    .map((pair) => pair.slice(COOKIE_NAME.length + 1));
  const [token] = tokens;
  return tokens.length === 1 && token !== undefined && isToken(token) ? token : null;
}

export function isSameOrigin(request: IncomingMessage): boolean {
  const { origin, host } = request.headers;
  const expected = `${CONNECTION_SCHEME}//${host}`;
  if (!origin || !host || !URL.canParse(expected)) return false;
  const site = request.headers['sec-fetch-site'];
  return origin === new URL(expected).origin && (!site || site === 'same-origin');
}
