import type { IncomingMessage } from 'node:http';
import { isToken } from './secrets';

const CONNECTION_SCHEME = 'http:';
const COOKIE_NAME = 'coachdesk_sesion';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export const isLoopbackHost = (hostname: string): boolean => LOOPBACK_HOSTS.has(hostname);

export interface OriginPolicy {
  publicOrigin: string | null;
  allowsPlainHttp: boolean;
}

function hostName(host: string): string | null {
  const url = `${CONNECTION_SCHEME}//${host}`;
  return URL.canParse(url) ? new URL(url).hostname : null;
}

export function needsSecureCookie(
  request: IncomingMessage,
  { publicOrigin, allowsPlainHttp }: OriginPolicy,
): boolean {
  if (publicOrigin !== null) return publicOrigin.startsWith('https:');
  if (allowsPlainHttp) return false;
  const host = hostName(request.headers.host ?? '');
  return host === null || !isLoopbackHost(host);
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

function ownOrigin(request: IncomingMessage, { publicOrigin }: OriginPolicy): string | null {
  if (publicOrigin !== null) return publicOrigin;
  const url = `${CONNECTION_SCHEME}//${request.headers.host ?? ''}`;
  return URL.canParse(url) ? new URL(url).origin : null;
}

export function isSameOrigin(request: IncomingMessage, policy: OriginPolicy): boolean {
  const { origin } = request.headers;
  const site = request.headers['sec-fetch-site'];
  return (
    origin !== undefined &&
    origin === ownOrigin(request, policy) &&
    (!site || site === 'same-origin')
  );
}
