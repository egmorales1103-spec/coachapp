import { useCallback, useEffect, useRef, useState } from 'react';
import type { Plan } from '../../../shared/plan';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Notice } from '../components/Notice';
import { Table } from '../components/Table';
import { Tag } from '../components/Tag';
import { Amount } from '../money/Amount';
import { PlanForm } from './PlanForm';
import styles from './PlansScreen.module.css';
import {
  activationActionLabel,
  CREATE_PLAN_LABEL,
  DEACTIVATED_PLAN_HELP,
  EDIT_PLAN_FORM_TITLE,
  EMPTY_PLAN_FORM,
  EMPTY_PLANS_DESCRIPTION,
  EMPTY_PLANS_TITLE,
  firstErrorMessage,
  isActivePlan,
  NEW_PLAN_FORM_TITLE,
  PLAN_ACTIVATION_UNEXPECTED_MESSAGE,
  PLANS_LIST_ERROR_TITLE,
  PLANS_LIST_UNEXPECTED_MESSAGE,
  PLANS_TABLE_HEADERS,
  PLANS_TITLE,
  planCountLabel,
  planFormValuesFrom,
  planPrice,
  planStatusLabel,
} from './plans-view';

type PlansLoad =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'loaded'; plans: Plan[] };

type Editor = { mode: 'closed' } | { mode: 'creating' } | { mode: 'editing'; plan: Plan };

type FocusTarget = { kind: 'create' } | { kind: 'edit' | 'activation'; planId: number };

export function PlansScreen() {
  const [load, setLoad] = useState<PlansLoad>({ status: 'loading' });
  const [editor, setEditor] = useState<Editor>({ mode: 'closed' });
  const [activationError, setActivationError] = useState<string | null>(null);
  const [changingPlanId, setChangingPlanId] = useState<number | null>(null);
  const isChangingRef = useRef(false);
  const latestLoad = useRef(0);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const rowButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusTarget = useRef<FocusTarget | null>(null);

  const reloadPlans = useCallback(async () => {
    const ticket = ++latestLoad.current;
    let next: PlansLoad;
    try {
      const result = await window.api.listPlans();
      next = result.ok
        ? { status: 'loaded', plans: result.value }
        : {
            status: 'failed',
            message: firstErrorMessage(result.errors, PLANS_LIST_UNEXPECTED_MESSAGE),
          };
    } catch {
      next = { status: 'failed', message: PLANS_LIST_UNEXPECTED_MESSAGE };
    }
    if (ticket === latestLoad.current) setLoad(next);
  }, []);

  useEffect(() => {
    void reloadPlans();
  }, [reloadPlans]);

  useEffect(() => {
    const target = focusTarget.current;
    const isBusy = editor.mode !== 'closed' || changingPlanId !== null;
    if (target === null || isBusy || load.status !== 'loaded') return;
    focusTarget.current = null;
    const button =
      target.kind === 'create'
        ? createButtonRef.current
        : rowButtons.current.get(`${target.kind}-${target.planId}`);
    button?.focus();
  }, [editor, load, changingPlanId]);

  function registerRowButton(key: string, button: HTMLButtonElement | null) {
    if (button) rowButtons.current.set(key, button);
    else rowButtons.current.delete(key);
  }

  function closeEditor() {
    focusTarget.current =
      editor.mode === 'editing' ? { kind: 'edit', planId: editor.plan.id } : { kind: 'create' };
    setEditor({ mode: 'closed' });
  }

  async function finishSaving() {
    closeEditor();
    await reloadPlans();
  }

  function retryLoad() {
    setLoad({ status: 'loading' });
    void reloadPlans();
  }

  async function toggleActivation(plan: Plan) {
    if (isChangingRef.current) return;
    isChangingRef.current = true;
    setChangingPlanId(plan.id);
    setActivationError(null);
    try {
      const input = { id: plan.id };
      const result = isActivePlan(plan)
        ? await window.api.deactivatePlan(input)
        : await window.api.reactivatePlan(input);
      if (result.ok) {
        focusTarget.current = { kind: 'activation', planId: plan.id };
        await reloadPlans();
      } else {
        setActivationError(firstErrorMessage(result.errors, PLAN_ACTIVATION_UNEXPECTED_MESSAGE));
      }
    } catch {
      setActivationError(PLAN_ACTIVATION_UNEXPECTED_MESSAGE);
    } finally {
      isChangingRef.current = false;
      setChangingPlanId(null);
    }
  }

  const plans = load.status === 'loaded' ? load.plans : null;
  let countLabel = 'Cargando…';
  if (load.status === 'failed') countLabel = 'Sin datos';
  else if (plans) countLabel = planCountLabel(plans.length);

  const createButton = (
    <Button ref={createButtonRef} icon="plus" onClick={() => setEditor({ mode: 'creating' })}>
      {CREATE_PLAN_LABEL}
    </Button>
  );

  return (
    <section className={styles.screen} aria-labelledby="plans-title">
      <header className={styles.header}>
        <div>
          <h1 id="plans-title">{PLANS_TITLE}</h1>
          <p className={styles.count}>{countLabel}</p>
        </div>
        {plans && plans.length > 0 && editor.mode === 'closed' && createButton}
      </header>

      {editor.mode !== 'closed' && (
        <PlanForm
          key={editor.mode === 'editing' ? editor.plan.id : 'new'}
          title={editor.mode === 'editing' ? EDIT_PLAN_FORM_TITLE : NEW_PLAN_FORM_TITLE}
          initialValues={
            editor.mode === 'editing' ? planFormValuesFrom(editor.plan) : EMPTY_PLAN_FORM
          }
          submit={(draft) =>
            editor.mode === 'editing'
              ? window.api.updatePlan({ ...draft, id: editor.plan.id })
              : window.api.createPlan(draft)
          }
          onSaved={finishSaving}
          onCancel={closeEditor}
          isEditing={editor.mode === 'editing'}
        />
      )}

      {load.status === 'failed' && (
        <Notice
          tone="error"
          title={PLANS_LIST_ERROR_TITLE}
          detail={load.message}
          action={
            <Button icon="refresh-cw" onClick={retryLoad}>
              Reintentar
            </Button>
          }
        />
      )}
      {activationError && <Notice tone="error" title={activationError} />}
      {plans?.length === 0 && editor.mode === 'closed' && (
        <EmptyState
          icon="tag"
          title={EMPTY_PLANS_TITLE}
          description={EMPTY_PLANS_DESCRIPTION}
          action={createButton}
        />
      )}
      {plans && plans.length > 0 && (
        <Table label={PLANS_TITLE} headers={PLANS_TABLE_HEADERS}>
          {plans.map((plan) => (
            <tr key={plan.id}>
              <td className={styles.name}>{plan.name}</td>
              <td>
                <Amount money={planPrice(plan)} />
              </td>
              <td>
                <Tag tone={isActivePlan(plan) ? 'emphasis' : 'neutral'}>
                  {planStatusLabel(plan)}
                </Tag>
                {!isActivePlan(plan) && <p className={styles.help}>{DEACTIVATED_PLAN_HELP}</p>}
              </td>
              <td>
                <div className={styles.actions}>
                  <Button
                    ref={(button) => registerRowButton(`edit-${plan.id}`, button)}
                    onClick={() => setEditor({ mode: 'editing', plan })}
                    disabled={editor.mode !== 'closed'}
                    aria-label={`Editar ${plan.name}`}
                  >
                    Editar
                  </Button>
                  <Button
                    ref={(button) => registerRowButton(`activation-${plan.id}`, button)}
                    onClick={() => void toggleActivation(plan)}
                    isLoading={changingPlanId === plan.id}
                    disabled={changingPlanId !== null}
                    aria-label={`${activationActionLabel(plan)} ${plan.name}`}
                  >
                    {activationActionLabel(plan)}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
