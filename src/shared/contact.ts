import type { ContactStage } from './rules/contact';

export type { ContactStage };

export interface Contact {
  id: number;
  name: string;
  stage: ContactStage;
  created_on: string;
}
