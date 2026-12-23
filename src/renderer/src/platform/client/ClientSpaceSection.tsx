import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientSpaceStatus, Invitation, Program } from '../../../../shared/platform/coach-ipc';
import { PROGRAM_LIMITS, type ProgramKind } from '../../../../shared/platform/programs';
import type { Result } from '../../../../shared/result';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/Notice';
import { Switch } from '../../components/Switch';
import { Tag } from '../../components/Tag';
import { CoachNameDialog } from '../shared/CoachNameDialog';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { EffectList } from '../shared/EffectList';
import { usePlatform } from '../shared/PlatformProvider';
import { platformApi } from '../shared/platform-api';
import { type Load, loadFrom, request } from '../shared/request';
import { dayLabel, localDate } from '../shared/time-view';
import type { ProgramEditing } from '../templates/ProgramBuilder';
import { TemplatePickerDialog } from '../templates/TemplatePickerDialog';
import { AssignedPrograms } from './AssignedPrograms';
import styles from './ClientSpaceSection.module.css';
import {
  accessView,
  CLIENT_ACTION_UNEXPECTED_MESSAGE,
  CLIENT_SPACE_LOAD_ERROR,
  CLIENT_SPACE_TITLE,
  CLIENT_SPACE_UNEXPECTED_MESSAGE,
  COACH_NAME_EMPTY_CODE,
  newestFirst,
  planRequestKey,
  publishBlocker,
  publishView,
  REVOKE_EFFECTS,
} from './client-space-view';
import { InvitationDialog } from './InvitationDialog';
import { MealStrip } from './MealStrip';
import { PlanRequests } from './PlanRequests';
import { SaveTemplateDialog } from './SaveTemplateDialog';
import { WorkoutItem } from './WorkoutItem';

const VISIBLE_WORKOUTS = 4;

type ClientSpaceSectionProps = {
  contact: { id: number; name: string };
  focusOnMount: boolean;
  onEditProgram: (editing: ProgramEditing) => void;
};

type OpenDialog =
  | { kind: 'invitation'; invitation: Invitation }
  | { kind: 'revoke' }
  | { kind: 'coach-name' }
  | { kind: 'template'; program: ProgramKind }
  | { kind: 'save-template'; program: Program }
  | { kind: 'remove'; program: Program };

type Feedback = { tone: 'success' | 'error'; title: string };

export function ClientSpaceSection({
  contact,
  focusOnMount,
  onEditProgram,
}: ClientSpaceSectionProps) {
  const contactId = contact.id;
  const { status, sync, isSyncing } = usePlatform();
  const [load, setLoad] = useState<Load<ClientSpaceStatus>>({ status: 'loading' });
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showsAllWorkouts, setShowsAllWorkouts] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const latestLoad = useRef(0);
  const isBusyRef = useRef(false);
  const mustFocus = useRef(focusOnMount);

  const reload = useCallback(async () => {
    const ticket = ++latestLoad.current;
    const outcome = await request(
      () => platformApi.getClientSpace({ contactId }),
      CLIENT_SPACE_UNEXPECTED_MESSAGE,
    );
    if (ticket === latestLoad.current) setLoad(loadFrom(outcome));
  }, [contactId]);

  const statusSignature = status && `${status.lastSyncedAt}/${status.pendingUploads}`;

  useEffect(() => {
    if (statusSignature !== null) void reload();
  }, [reload, statusSignature]);

  useEffect(() => {
    if (load.status !== 'loaded' || !mustFocus.current) return;
    mustFocus.current = false;
    titleRef.current?.focus();
  }, [load.status]);

  async function run<T>(name: string, call: () => Promise<Result<T>>) {
    if (isBusyRef.current) return null;
    isBusyRef.current = true;
    setBusy(name);
    setFeedback(null);
    const outcome = await request(call, CLIENT_ACTION_UNEXPECTED_MESSAGE);
    isBusyRef.current = false;
    setBusy(null);
    return outcome;
  }

  async function changeSpace(
    name: string,
    call: () => Promise<Result<ClientSpaceStatus>>,
    success: string | null,
  ) {
    const outcome = await run(name, call);
    if (!outcome) return;
    if (outcome.ok) {
      latestLoad.current++;
      setLoad({ status: 'loaded', value: outcome.value });
      setDialog(null);
      if (success) setFeedback({ tone: 'success', title: success });
    } else if (outcome.code === COACH_NAME_EMPTY_CODE) {
      setDialog({ kind: 'coach-name' });
    } else {
      setDialog(null);
      setFeedback({ tone: 'error', title: outcome.message });
    }
  }

  const publish = () =>
    changeSpace('publish', () => platformApi.publishClient({ contactId }), null);

  function startPublishing() {
    if (status?.coachName.trim() === '') setDialog({ kind: 'coach-name' });
    else void publish();
  }

  async function invite() {
    const outcome = await run('invite', () => platformApi.inviteClient({ contactId }));
    if (!outcome) return;
    if (outcome.ok) setDialog({ kind: 'invitation', invitation: outcome.value });
    else setFeedback({ tone: 'error', title: outcome.message });
    await reload();
  }

  async function removeProgram(program: Program) {
    const outcome = await run('remove', () => platformApi.archiveProgram({ id: program.id }));
    if (!outcome) return;
    setDialog(null);
    setFeedback(
      outcome.ok
        ? { tone: 'success', title: `Quitaste «${program.name}».` }
        : { tone: 'error', title: outcome.message },
    );
    await reload();
  }

  const heading = (
    <h2 id="client-space-title" ref={titleRef} tabIndex={-1}>
      {CLIENT_SPACE_TITLE}
    </h2>
  );

  if (load.status !== 'loaded') {
    return (
      <section className={styles.space} aria-labelledby="client-space-title">
        <div className={styles.header}>{heading}</div>
        {load.status === 'loading' ? (
          <p className={styles.loading}>Cargando…</p>
        ) : (
          <Notice
            tone="error"
            title={CLIENT_SPACE_LOAD_ERROR}
            detail={load.message}
            action={
              <Button icon="refresh-cw" onClick={() => void reload()}>
                Reintentar
              </Button>
            }
          />
        )}
      </section>
    );
  }

  const space = load.value;
  const now = new Date();
  const today = localDate(now);
  const access = accessView(space, now);
  const publication = publishView(space, now);
  const blocker = publishBlocker(space);
  const canPublish = publication.state === 'nothing' || publication.state === 'changes';
  const workouts = newestFirst(space.workouts);
  const visibleWorkouts = showsAllWorkouts ? workouts : workouts.slice(0, VISIBLE_WORKOUTS);

  return (
    <section className={styles.space} aria-labelledby="client-space-title">
      <div className={styles.header}>
        {heading}
        <Tag tone={access.tone} icon={access.icon}>
          {access.tag}
        </Tag>
      </div>

      {space.asksDeletion && (
        <Notice
          tone="warning"
          title={`${contact.name} pidió que borrés sus datos`}
          detail="Al revocar el acceso se borra del servidor todo lo suyo. Tus registros de esta computadora se conservan."
          action={
            access.canRevoke && (
              <Button onClick={() => setDialog({ kind: 'revoke' })}>Revocar acceso</Button>
            )
          }
        />
      )}
      {feedback && <Notice tone={feedback.tone} title={feedback.title} />}

      <div className={styles.grid}>
        <div className={styles.card}>
          <div className={styles.state}>
            <span className={styles.stateIcon}>
              <Icon name={publication.icon} size={18} />
            </span>
            <div className={styles.stateText} role="status">
              <span className={styles.stateTitle}>{publication.title}</span>
              <span className={styles.stateDetail}>{publication.detail}</span>
            </div>
          </div>
          {canPublish && (
            <div className={styles.actions}>
              <Button
                variant="primary"
                icon="cloud-upload"
                isLoading={busy === 'publish'}
                loadingLabel="Publicando…"
                disabled={blocker !== null}
                onClick={startPublishing}
              >
                {publication.actionLabel}
              </Button>
              {blocker && <span className={styles.blocker}>{blocker}</span>}
            </div>
          )}
          {publication.state === 'waiting' && (
            <div className={styles.actions}>
              <Button icon="refresh-cw" isLoading={isSyncing} onClick={() => void sync()}>
                Intentar subir
              </Button>
            </div>
          )}
        </div>
        <div className={styles.card}>
          <div className={styles.state}>
            <span className={styles.stateIcon}>
              <Icon name="user-round-check" size={18} />
            </span>
            <div className={styles.stateText}>
              <span className={styles.stateTitle}>Acceso desde el celular</span>
              <span className={styles.stateDetail}>{access.detail}</span>
            </div>
          </div>
          <div className={styles.actions}>
            <Button
              isLoading={busy === 'invite'}
              loadingLabel="Generando…"
              onClick={() => void invite()}
            >
              {access.inviteLabel}
            </Button>
            {access.canRevoke && (
              <Button variant="danger" onClick={() => setDialog({ kind: 'revoke' })}>
                Revocar acceso
              </Button>
            )}
          </div>
        </div>

        <div className={styles.column}>
          <div className={styles.card}>
            <AssignedPrograms
              routines={space.routines}
              diet={space.diet}
              onCreate={(kind) => onEditProgram({ kind, program: null })}
              onEdit={(program) => onEditProgram({ kind: program.kind, program })}
              onPickTemplate={(program) => setDialog({ kind: 'template', program })}
              onSaveAsTemplate={(program) => setDialog({ kind: 'save-template', program })}
              onRemove={(program) => setDialog({ kind: 'remove', program })}
            />
          </div>
          {space.access !== 'revoked' && (
            <div className={styles.card}>
              <Switch
                label="Compartir membresía y cobros"
                detail={
                  space.sharesBilling
                    ? 'Ve su plan, sus fechas y sus cobros. Se actualizan solos.'
                    : 'No ve su plan ni sus cobros.'
                }
                isOn={space.sharesBilling}
                isBusy={busy === 'billing'}
                onChange={(isShared) =>
                  void changeSpace(
                    'billing',
                    () => platformApi.setBillingShared({ contactId, isShared }),
                    null,
                  )
                }
              />
            </div>
          )}
        </div>
        <div className={styles.column}>
          <div className={styles.card}>
            <h3>Comidas de los últimos 14 días</h3>
            <MealStrip meals={space.meals} today={today} />
          </div>
          {space.planRequests.length > 0 && (
            <div className={styles.card}>
              <h3>Pedidos de plan</h3>
              <PlanRequests
                requests={space.planRequests}
                showsClient={false}
                busyKey={busy}
                onResolve={(planRequest) =>
                  void changeSpace(
                    planRequestKey(planRequest),
                    () => platformApi.resolvePlanRequest({ uid: planRequest.uid, contactId }),
                    null,
                  )
                }
              />
            </div>
          )}
        </div>
      </div>

      <div className={styles.card}>
        <h3>Entrenamientos</h3>
        {workouts.length === 0 ? (
          <p className={styles.loading}>
            Cuando tu cliente termine un entrenamiento, lo ves acá serie por serie.
          </p>
        ) : (
          <ul className={styles.workouts}>
            {visibleWorkouts.map((workout, index) => (
              <li key={workout.uid}>
                <WorkoutItem
                  workout={workout}
                  title={workout.dayName}
                  subtitle={`${dayLabel(workout.performedOn, today)} · ${workout.routineName}`}
                  routines={space.routines}
                  isOpenAtStart={index === 0}
                />
              </li>
            ))}
          </ul>
        )}
        {workouts.length > VISIBLE_WORKOUTS && (
          <div>
            <Button onClick={() => setShowsAllWorkouts(!showsAllWorkouts)}>
              {showsAllWorkouts ? 'Ver menos' : `Ver los ${workouts.length} entrenamientos`}
            </Button>
          </div>
        )}
      </div>

      {dialog?.kind === 'invitation' && (
        <InvitationDialog
          invitation={dialog.invitation}
          contactName={contact.name}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'coach-name' && (
        <CoachNameDialog
          title="¿Cómo te llamás?"
          description="Tu cliente ve este nombre en su espacio. Lo escribís una vez y lo podés cambiar en Actividad."
          submitLabel="Guardar y publicar"
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void publish();
          }}
        />
      )}
      {dialog?.kind === 'template' && (
        <TemplatePickerDialog
          kind={dialog.program}
          contactId={contactId}
          replaces={dialog.program === 'diet' ? (space.diet?.name ?? null) : null}
          onClose={() => setDialog(null)}
          onAssigned={() => {
            setDialog(null);
            void reload();
          }}
        />
      )}
      {dialog?.kind === 'save-template' && (
        <SaveTemplateDialog
          program={dialog.program}
          maxLength={PROGRAM_LIMITS.name}
          onClose={() => setDialog(null)}
          onSaved={(name) => {
            setDialog(null);
            setFeedback({ tone: 'success', title: `Guardaste la plantilla «${name}».` });
          }}
        />
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title={`¿Quitar «${dialog.program.name}»?`}
          confirmLabel="Quitar"
          isBusy={busy === 'remove'}
          onCancel={() => setDialog(null)}
          onConfirm={() => void removeProgram(dialog.program)}
        >
          <p>
            Tu cliente la deja de ver cuando publiqués los cambios. Sus entrenamientos y comidas
            anteriores se conservan.
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'revoke' && (
        <ConfirmDialog
          title={`¿Revocar el acceso de ${contact.name}?`}
          confirmLabel="Revocar y borrar del servidor"
          isBusy={busy === 'revoke'}
          onCancel={() => setDialog(null)}
          onConfirm={() =>
            void changeSpace(
              'revoke',
              () => platformApi.revokeClient({ contactId }),
              'Acceso revocado.',
            )
          }
        >
          <EffectList effects={REVOKE_EFFECTS} />
        </ConfirmDialog>
      )}
    </section>
  );
}
