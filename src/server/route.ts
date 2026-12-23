import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import type { ClientStore } from './client-store';
import type { CoachStore } from './coach-store';
import type { DiskCleaner } from './disk-cleaner';
import type { OriginPolicy } from './session-cookie';

export type AttemptKind = 'enroll' | 'redeem';

export interface Services {
  coach: CoachStore;
  client: ClientStore;
  cleaner: DiskCleaner;
  enrollmentKey: string;
  originPolicy: OriginPolicy;
}

export interface RouteInput {
  request: IncomingMessage;
  pathParameter: string;
  query: URLSearchParams;
  body: unknown;
  now: Date;
}

export interface Reply {
  body: unknown;
  text?: AsyncIterable<string>;
  headers?: OutgoingHttpHeaders;
  settled?: Promise<void>;
}

export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  template: string;
  attempts?: AttemptKind;
  isClientWrite?: boolean;
  takesBody: boolean;
  maxBodyBytes?: number;
  authorize?: (input: RouteInput) => void;
  handle: (input: RouteInput) => Reply;
}

export const SMALL_BODY_BYTES = 4096;

export const PATH_PARAMETER = ':cliente';

export const EMPTY_REPLY: Reply = { body: {} };
