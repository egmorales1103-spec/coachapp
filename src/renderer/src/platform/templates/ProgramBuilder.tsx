import type { Program } from '../../../../shared/platform/coach-ipc';
import type { ProgramKind } from '../../../../shared/platform/programs';
import { DietBuilder } from '../diets/DietBuilder';
import { RoutineBuilder } from '../routines/RoutineBuilder';
import type { ProgramOwner } from '../shared/use-program-editor';

export type ProgramEditing = { kind: ProgramKind; program: Program | null };

type ProgramBuilderProps = {
  editing: ProgramEditing;
  owner: ProgramOwner | null;
  backLabel: string;
  onBack: () => void;
};

export function ProgramBuilder({ editing, ...props }: ProgramBuilderProps) {
  const { kind, program } = editing;
  return kind === 'routine' ? (
    <RoutineBuilder program={program?.kind === 'routine' ? program : null} {...props} />
  ) : (
    <DietBuilder program={program?.kind === 'diet' ? program : null} {...props} />
  );
}
