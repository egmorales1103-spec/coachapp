import { useCallback, useEffect, useRef, useState } from 'react';
import type { Contact } from '../../../../shared/contact';
import type { Program } from '../../../../shared/platform/coach-ipc';
import type { ProgramKind } from '../../../../shared/platform/programs';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { IconButton } from '../../components/IconButton';
import { Notice } from '../../components/Notice';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { copyName } from '../shared/form-view';
import { usePlatform } from '../shared/PlatformProvider';
import { platformApi } from '../shared/platform-api';
import { type Load, loadFrom, request } from '../shared/request';
import { elapsedLabel } from '../shared/time-view';
import { WeekBar } from '../shared/WeekBar';
import { NO_FIXED_DAY_LABEL } from '../shared/weekdays-view';
import { AssignDialog } from './AssignDialog';
import { ProgramBuilder, type ProgramEditing } from './ProgramBuilder';
import {
  KIND_TEXTS,
  PROGRAM_ACTION_UNEXPECTED_MESSAGE,
  PROGRAMS_UNEXPECTED_MESSAGE,
  programGroups,
  programLines,
  templateCountLabel,
  templatesOf,
  usedWeekdays,
} from './programs-view';
import styles from './TemplatesScreen.module.css';

const VISIBLE_LINES = 4;

type TemplatesScreenProps = {
  kind: ProgramKind;
  onOpenContact: (contactId: number) => void;
};

type OpenDialog = { kind: 'assign' | 'archive'; program: Program };
type Feedback =
  | { tone: 'success'; title: string; contactId: number | null }
  | { tone: 'error'; title: string };

export function TemplatesScreen({ kind, onOpenContact }: TemplatesScreenProps) {
  const texts = KIND_TEXTS[kind];
  const { isClientAccessEnabled } = usePlatform();
  const [load, setLoad] = useState<Load<Program[]>>({ status: 'loading' });
  const [editing, setEditing] = useState<ProgramEditing | null>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const latestLoad = useRef(0);

  const reload = useCallback(async () => {
    const ticket = ++latestLoad.current;
    const outcome = await request(
      () => platformApi.listPrograms({ kind }),
      PROGRAMS_UNEXPECTED_MESSAGE,
    );
    if (ticket === latestLoad.current) setLoad(loadFrom(outcome));
  }, [kind]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function duplicate(program: Program) {
    if (busyId !== null) return;
    setBusyId(program.id);
    const outcome = await request(
      () =>
        platformApi.createProgram({
          kind: program.kind,
          name: copyName(program.name),
          body: program.body,
          contactId: null,
        }),
      PROGRAM_ACTION_UNEXPECTED_MESSAGE,
    );
    setBusyId(null);
    setFeedback(
      outcome.ok
        ? { tone: 'success', title: `Se creó «${outcome.value.name}».`, contactId: null }
        : { tone: 'error', title: outcome.message },
    );
    await reload();
  }

  async function archive(program: Program) {
    if (busyId !== null) return;
    setBusyId(program.id);
    const outcome = await request(
      () => platformApi.archiveProgram({ id: program.id }),
      PROGRAM_ACTION_UNEXPECTED_MESSAGE,
    );
    setBusyId(null);
    setDialog(null);
    setFeedback(
      outcome.ok
        ? { tone: 'success', title: `Archivaste «${program.name}».`, contactId: null }
        : { tone: 'error', title: outcome.message },
    );
    await reload();
    titleRef.current?.focus();
  }

  function finishAssigning(program: Program, contact: Contact) {
    setDialog(null);
    setFeedback({
      tone: 'success',
      title: `Asignaste «${program.name}» a ${contact.name}. La ve cuando la publiqués desde su ficha.`,
      contactId: contact.id,
    });
  }

  function closeEditor() {
    setEditing(null);
    void reload().then(() => titleRef.current?.focus());
  }

  if (editing) {
    return (
      <ProgramBuilder
        editing={editing}
        owner={null}
        backLabel={texts.backLabel}
        onBack={closeEditor}
      />
    );
  }

  const templates = load.status === 'loaded' ? templatesOf(load.value, kind) : null;
  let countText = 'Cargando…';
  if (load.status === 'failed') countText = 'Sin datos';
  else if (templates) countText = templateCountLabel(templates.length);

  const createButton = (
    <Button
      variant="primary"
      icon="plus"
      onClick={() => {
        setFeedback(null);
        setEditing({ kind, program: null });
      }}
    >
      {texts.create}
    </Button>
  );

  const contactToOpen = feedback?.tone === 'success' ? feedback.contactId : null;

  return (
    <section className={styles.screen} aria-labelledby="templates-title">
      <header className={styles.header}>
        <div>
          <h1 id="templates-title" ref={titleRef} tabIndex={-1}>
            {texts.title}
          </h1>
          <p className={styles.count}>{countText}</p>
        </div>
        {templates && templates.length > 0 && createButton}
      </header>

      {feedback && (
        <Notice
          tone={feedback.tone}
          title={feedback.title}
          action={
            contactToOpen !== null && (
              <Button onClick={() => onOpenContact(contactToOpen)}>Ver ficha</Button>
            )
          }
        />
      )}
      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={texts.loadError}
          detail={load.message}
          action={
            <Button icon="refresh-cw" onClick={() => void reload()}>
              Reintentar
            </Button>
          }
        />
      )}
      {templates?.length === 0 && (
        <EmptyState
          icon={kind === 'routine' ? 'dumbbell' : 'utensils'}
          title={texts.emptyTitle}
          description={texts.emptyDescription}
          action={createButton}
        />
      )}
      {templates && templates.length > 0 && (
        <ul className={styles.grid}>
          {templates.map((program) => (
            <li key={program.id}>
              <TemplateCard
                program={program}
                canAssign={isClientAccessEnabled}
                isBusy={busyId === program.id}
                onEdit={() => {
                  setFeedback(null);
                  setEditing({ kind, program });
                }}
                onDuplicate={() => void duplicate(program)}
                onArchive={() => setDialog({ kind: 'archive', program })}
                onAssign={() => setDialog({ kind: 'assign', program })}
              />
            </li>
          ))}
        </ul>
      )}

      {dialog?.kind === 'assign' && (
        <AssignDialog
          program={dialog.program}
          onClose={() => setDialog(null)}
          onAssigned={(contact) => finishAssigning(dialog.program, contact)}
        />
      )}
      {dialog?.kind === 'archive' && (
        <ConfirmDialog
          title={texts.archiveTitle}
          confirmLabel="Archivar"
          isBusy={busyId === dialog.program.id}
          onCancel={() => setDialog(null)}
          onConfirm={() => void archive(dialog.program)}
        >
          <p>
            «{dialog.program.name}» deja de aparecer en la app y no se puede recuperar desde acá.
            Las copias que ya asignaste a tus clientes no cambian.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}

type TemplateCardProps = {
  program: Program;
  canAssign: boolean;
  isBusy: boolean;
  onEdit: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onAssign: () => void;
};

function TemplateCard({
  program,
  canAssign,
  isBusy,
  onEdit,
  onDuplicate,
  onArchive,
  onAssign,
}: TemplateCardProps) {
  const lines = programLines(program);
  const hiddenLines = lines.length - VISIBLE_LINES;
  const groups = programGroups(program);

  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <h2>
          <button type="button" className={styles.name} onClick={onEdit}>
            {program.name}
          </button>
        </h2>
        <p className={styles.meta}>
          {groups.length > 0
            ? groups.join(', ')
            : `Editada ${elapsedLabel(program.updatedAt, new Date())}`}
        </p>
      </div>
      <WeekBar weekdays={usedWeekdays(program)} whenEmpty={NO_FIXED_DAY_LABEL} />
      <ul className={styles.lines}>
        {lines.slice(0, hiddenLines > 1 ? VISIBLE_LINES : undefined).map((line) => (
          <li key={line.id}>
            <span className={styles.lineName}>{line.name}</span>
            <span className={styles.lineDetail}>{line.detail}</span>
          </li>
        ))}
        {hiddenLines > 1 && <li className={styles.more}>y {hiddenLines} más</li>}
        {lines.length === 0 && <li className={styles.more}>Todavía está vacía</li>}
      </ul>
      <div className={styles.cardActions}>
        <Button onClick={onEdit} aria-label={`Editar ${program.name}`}>
          Editar
        </Button>
        {canAssign && (
          <Button onClick={onAssign} aria-label={`Asignar ${program.name}`}>
            Asignar
          </Button>
        )}
        <span className={styles.spacer} />
        <IconButton
          icon="copy"
          label={`Duplicar ${program.name}`}
          isBusy={isBusy}
          onClick={onDuplicate}
        />
        <IconButton icon="archive" label={`Archivar ${program.name}`} onClick={onArchive} />
      </div>
    </article>
  );
}
