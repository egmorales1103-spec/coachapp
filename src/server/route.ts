import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import type { ClientStore } from './client-store';
import type { CoachStore } from './coach-store';

export type AttemptKind = 'enroll' | 'redeem';

export interface Services {
  coach: CoachStore;
  client: ClientStore;
  enrollmentKey: string;
  allowsPlainHttp: boolean;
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
  headers?: OutgoingHttpHeaders;
}

export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  template: string;
  attempts?: AttemptKind;
  isClientWrite?: boolean;
  takesBody: boolean;
  authorize?: (input: RouteInput) => void;
  handle: (input: RouteInput) => Reply;
}

export const PATH_PARAMETER = ':cliente';

export const EMPTY_REPLY: Reply = { body: {} };
