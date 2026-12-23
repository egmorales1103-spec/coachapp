import type { ClientEvent, SequencedEvent } from './client-events';
import type { VersionedSnapshot } from './snapshot';

export const API_VERSION = 1;
export const CONSENT_VERSION = 1;
export const EVENTS_PAGE_SIZE = 100;
export const EVENTS_PAGE_BYTES = 2_000_000;
export const RECENT_EVENTS_SIZE = 1000;
export const RECENT_EVENTS_BYTES = 1_000_000;
export const MAX_REQUEST_BYTES = 1_500_000;
export const EVENTS_BATCH_BYTES = 500_000;

export const COACH_API = {
  enroll: '/api/coach/enroll',
  status: '/api/coach/status',
  events: '/api/coach/events',
  acknowledge: '/api/coach/events/ack',
  snapshot: (clientId: string) => `/api/coach/clients/${clientId}/snapshot`,
  invitation: (clientId: string) => `/api/coach/clients/${clientId}/invitation`,
  access: (clientId: string) => `/api/coach/clients/${clientId}/access`,
} as const;

export const ACCESS_THROUGH_PARAMETER = 'through';

export const CLIENT_API = {
  redeem: '/api/client/redeem',
  me: '/api/client/me',
  consent: '/api/client/consent',
  events: '/api/client/events',
  export: '/api/client/export',
  logout: '/api/client/logout',
} as const;

export const SPACE_HEADER = 'x-coachdesk-space';
export const SPACE_MISMATCH_CODE = 'space-mismatch';

export interface ApiFailure {
  error: { code: string; message: string };
}

export interface EnrollRequest {
  enrollmentKey: string;
}

export interface EnrollResponse {
  token: string;
}

export interface SnapshotAccepted {
  revision: number;
}

export interface StaleRevisionFailure extends ApiFailure {
  currentRevision: number;
}

export interface InvitationRequest {
  id: string;
  codeHash: string;
  expiresAt: string;
}

export interface CoachStatusClient {
  clientId: string;
  name: string | null;
  publishedRevision: number | null;
  joinedAt: string | null;
}

export interface CoachStatusResponse {
  apiVersion: number;
  acknowledgedThrough: number;
  clients: CoachStatusClient[];
}

export interface AccessRemoved {
  clientId: string;
  removed: true;
}

export interface EventsPendingFailure extends ApiFailure {
  pendingThrough: number;
}

export interface EventsPage {
  events: SequencedEvent[];
  hasMore: boolean;
}

export interface AcknowledgeRequest {
  through: number;
}

export interface RedeemRequest {
  code: string;
}

export interface RedeemAccepted {
  spaceId: string;
}

export interface ConsentRequiredFailure extends ApiFailure {
  spaceId: string;
}

export interface ConsentRequest {
  version: number;
}

export interface ClientSpace {
  spaceId: string;
  consentVersion: number | null;
  published: VersionedSnapshot | null;
  events: ClientEvent[];
}

export interface EventsAccepted {
  accepted: string[];
}
