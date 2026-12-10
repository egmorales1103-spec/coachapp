import { describe, expect, it } from 'vitest';
import {
  CLIENT_STAGE_HINT,
  LOSE_CONFIRM_LABEL,
  loseConfirmationText,
  REENTRY_HINT,
  STAGE_CHANGE_UNEXPECTED_MESSAGE,
  stageActionsFor,
  stageChangeFailure,
  stageMovedMessage,
  stageSectionHint,
} from '../src/renderer/src/contacts/stage-view';
import { allowedNextStages, CONTACT_STAGES, type ContactStage } from '../src/shared/rules';

const EXPECTED_BUTTONS: Record<ContactStage, readonly string[]> = {
  lead: ['Mover a Contactado', 'Mover a Negociando', 'Marcar como perdido'],
  contactado: ['Mover a Lead', 'Mover a Negociando', 'Marcar como perdido'],
  negociando: ['Mover a Lead', 'Mover a Contactado', 'Marcar como perdido'],
  cliente: [],
  ex_cliente: ['Reingresar como Contactado', 'Reingresar como Negociando'],
  perdido: ['Reingresar como Contactado', 'Reingresar como Negociando'],
};

describe('stageActionsFor', () => {
  it.each(CONTACT_STAGES)(
    'desde %s ofrece exactamente los destinos manuales de la regla',
    (stage) => {
      const actions = stageActionsFor(stage);
      expect(actions.map((action) => action.to)).toEqual(allowedNextStages(stage, 'manual'));
      expect(actions.map((action) => action.label)).toEqual(EXPECTED_BUTTONS[stage]);
    },
  );

  it('nunca ofrece pasar a cliente ni a ex cliente', () => {
    const destinations = CONTACT_STAGES.flatMap((stage) =>
      stageActionsFor(stage).map((action) => action.to),
    );
    expect(destinations).not.toContain('cliente');
    expect(destinations).not.toContain('ex_cliente');
  });

  it('marca como pérdida solo el paso a perdido', () => {
    const lossActions = CONTACT_STAGES.flatMap(stageActionsFor).filter(
      (action) => action.kind === 'lose',
    );
    expect(lossActions.every((action) => action.to === 'perdido')).toBe(true);
    expect(lossActions.every((action) => action.label === LOSE_CONFIRM_LABEL)).toBe(true);
  });

  it('desde perdido y ex cliente todo es reingreso', () => {
    for (const stage of ['perdido', 'ex_cliente'] as const) {
      expect(stageActionsFor(stage).every((action) => action.kind === 'reenter')).toBe(true);
    }
  });
});

describe('stageSectionHint', () => {
  it('explica cómo sale un cliente y que el reingreso conserva el historial', () => {
    expect(stageSectionHint('cliente')).toBe(CLIENT_STAGE_HINT);
    expect(CLIENT_STAGE_HINT).toBe(
      'Podés pasarlo a ex cliente cuando no le quede ninguna membresía activa.',
    );
    expect(stageSectionHint('perdido')).toBe(REENTRY_HINT);
    expect(stageSectionHint('ex_cliente')).toBe(REENTRY_HINT);
  });

  it('no muestra ayuda en lead, contactado ni negociando', () => {
    expect(stageSectionHint('lead')).toBeNull();
    expect(stageSectionHint('contactado')).toBeNull();
    expect(stageSectionHint('negociando')).toBeNull();
  });
});

describe('textos de la sección', () => {
  it('nombra a la persona en la confirmación de perdido', () => {
    expect(loseConfirmationText('Ana Pérez')).toBe(
      '¿Marcar a Ana Pérez como perdido? Para volver, reingresa como contactado o negociando.',
    );
  });

  it('dice la etapa nueva después de mover', () => {
    expect(stageMovedMessage('negociando')).toBe('Ahora está en Negociando.');
    expect(stageMovedMessage('ex_cliente')).toBe('Ahora está en Ex cliente.');
  });
});

describe('stageChangeFailure', () => {
  it('usa el mensaje del canal', () => {
    expect(
      stageChangeFailure([
        { code: 'stage-unchanged', message: 'El contacto ya está en esa etapa.' },
      ]),
    ).toEqual({ message: 'El contacto ya está en esa etapa.', contactIsGone: false });
  });

  it('pide recargar el contacto si ya no existe o el id no sirve', () => {
    expect(stageChangeFailure([{ code: 'contact-not-found', message: 'x' }]).contactIsGone).toBe(
      true,
    );
    expect(stageChangeFailure([{ code: 'contact-id-invalid', message: 'x' }]).contactIsGone).toBe(
      true,
    );
  });

  it('sin errores usa el mensaje genérico', () => {
    expect(stageChangeFailure([])).toEqual({
      message: STAGE_CHANGE_UNEXPECTED_MESSAGE,
      contactIsGone: false,
    });
  });
});
