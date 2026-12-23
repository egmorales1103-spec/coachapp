import { createHash } from 'node:crypto';

export const spaceIdOf = (workspaceId: number, clientUid: string): string =>
  createHash('sha256').update(`coachdesk-espacio:${workspaceId}:${clientUid}`).digest('hex');
