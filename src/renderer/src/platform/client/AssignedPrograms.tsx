import type { Program } from '../../../../shared/platform/coach-ipc';
import {
  PROGRAM_LIMITS,
  type ProgramKind,
  publishableProblem,
} from '../../../../shared/platform/programs';
import type { IconName } from '../../assets/icons/lucide-icons';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { programSummary } from '../templates/programs-view';
import styles from './AssignedPrograms.module.css';

type AssignedProgramsProps = {
  routines: readonly Program[];
  diet: Program | null;
  onCreate: (kind: ProgramKind) => void;
  onEdit: (program: Program) => void;
  onPickTemplate: (kind: ProgramKind) => void;
  onSaveAsTemplate: (program: Program) => void;
  onRemove: (program: Program) => void;
};

const GROUPS: readonly { kind: ProgramKind; title: string; empty: string; icon: IconName }[] = [
  { kind: 'routine', title: 'Rutinas', empty: 'Sin rutinas asignadas', icon: 'dumbbell' },
  { kind: 'diet', title: 'Dieta', empty: 'Sin dieta asignada', icon: 'utensils' },
];

export function AssignedPrograms({ routines, diet, ...actions }: AssignedProgramsProps) {
  const programsOf = (kind: ProgramKind) => {
    if (kind === 'routine') return routines;
    return diet ? [diet] : [];
  };

  return (
    <div className={styles.groups}>
      {GROUPS.map(({ kind, title, empty, icon }) => {
        const programs = programsOf(kind);
        const isFull = kind === 'routine' && programs.length >= PROGRAM_LIMITS.assignedRoutines;
        return (
          <section key={kind} aria-label={title} className={styles.group}>
            <h3>{title}</h3>
            {programs.length === 0 && <p className={styles.empty}>{empty}</p>}
            {programs.length > 0 && (
              <ul className={styles.programs}>
                {programs.map((program) => {
                  const problem = publishableProblem(program);
                  return (
                    <li key={program.id}>
                      <span className={styles.iconBox}>
                        <Icon name={icon} size={18} />
                      </span>
                      <span className={styles.text}>
                        <button
                          type="button"
                          className={styles.name}
                          onClick={() => actions.onEdit(program)}
                        >
                          {program.name}
                        </button>
                        <span className={problem ? styles.problem : styles.detail}>
                          {problem ?? programSummary(program)}
                        </span>
                      </span>
                      <span className={styles.actions}>
                        <IconButton
                          icon="pencil"
                          label={`Editar ${program.name}`}
                          onClick={() => actions.onEdit(program)}
                        />
                        <IconButton
                          icon="copy"
                          label={`Guardar ${program.name} como plantilla`}
                          onClick={() => actions.onSaveAsTemplate(program)}
                        />
                        <IconButton
                          icon="trash-2"
                          label={`Quitar ${program.name}`}
                          onClick={() => actions.onRemove(program)}
                        />
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {isFull ? (
              <p className={styles.empty}>
                Ya tiene {PROGRAM_LIMITS.assignedRoutines} rutinas, el máximo por cliente.
              </p>
            ) : (
              <div className={styles.add}>
                <Button onClick={() => actions.onPickTemplate(kind)}>Usar plantilla</Button>
                {(kind === 'routine' || !diet) && (
                  <Button icon="plus" onClick={() => actions.onCreate(kind)}>
                    {kind === 'routine' ? 'Crear rutina' : 'Crear dieta'}
                  </Button>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
