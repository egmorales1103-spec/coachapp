import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  buildPipeline,
  dropOutcome,
  dropTargetDescription,
  dropTargetKindFor,
  isCollapsedByDefault,
  toggleStageLabel,
} from '../src/renderer/src/pipeline/pipeline-view';
import type { Contact } from '../src/shared/contact';
import type { PendingFollowUp } from '../src/shared/follow-up';
import {
  allowedNextStages,
  CONTACT_STAGES,
  type ContactStage,
  type IsoDate,
} from '../src/shared/rules';

const TODAY = '2026-12-05';

const contactOf = (id: number, stage: ContactStage = 'lead'): Contact => ({
  id,
  name: `Persona Ficticia ${id}`,
  stage,
  created_on: '2026-12-01',
  phone: null,
  origin: null,
});

const followUpOf = (contactId: number, dueOn: string | null, overdue = false): PendingFollowUp => ({
  id: contactId * 10,
  contact_id: contactId,
  due_on: dueOn as IsoDate | null,
  note: 'Llamar',
  done_on: null,
  overdue,
});

const idsOf = (contacts: readonly { contact: Contact }[]) =>
  contacts.map((card) => card.contact.id);

describe('buildPipeline', () => {
  it('arma una columna por etapa en el orden de CONTACT_STAGES con su cantidad', () => {
    const contacts = CONTACT_STAGES.map((stage, index) => contactOf(index + 1, stage));
    const columns = buildPipeline(contacts, []);
    expect(columns.map((column) => column.stage)).toEqual([...CONTACT_STAGES]);
    expect(columns.map((column) => column.cards.length)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('una etapa sin contactos queda como columna vacía', () => {
    const columns = buildPipeline([contactOf(1, 'lead')], []);
    expect(columns.find((column) => column.stage === 'cliente')?.cards).toEqual([]);
  });

  it('sin contactos devuelve todas las columnas vacías', () => {
    expect(buildPipeline([], []).every((column) => column.cards.length === 0)).toBe(true);
  });

  it('ordena: atrasados, después por fecha más cercana, sin fecha y al final sin seguimiento', () => {
    const contacts = [1, 2, 3, 4, 5, 6, 7].map((id) => contactOf(id, 'negociando'));
    const pending = [
      followUpOf(1, '2026-12-20'),
      followUpOf(2, null),
      followUpOf(3, '2026-12-03', true),
      followUpOf(4, TODAY),
      followUpOf(5, '2026-11-30', true),
      followUpOf(7, '2026-12-06'),
    ];
    const [, , negotiating] = buildPipeline(contacts, pending);
    expect(idsOf(negotiating?.cards ?? [])).toEqual([5, 3, 4, 7, 1, 2, 6]);
  });

  it('un perdido con fecha pasada no se ordena como atrasado: el orden sigue a overdue', () => {
    const contacts = [contactOf(1, 'perdido'), contactOf(2, 'perdido')];
    const pending = [followUpOf(1, '2026-12-10'), followUpOf(2, '2026-11-01', false)];
    const lost = buildPipeline(contacts, pending).find((column) => column.stage === 'perdido');
    expect(idsOf(lost?.cards ?? [])).toEqual([2, 1]);
    expect(lost?.cards.every((card) => card.followUp?.overdue === false)).toBe(true);
  });

  it('a igual fecha conserva el orden de la lista de contactos', () => {
    const contacts = [contactOf(9), contactOf(3), contactOf(5)];
    const pending = [followUpOf(9, TODAY), followUpOf(3, TODAY), followUpOf(5, TODAY)];
    const [leads] = buildPipeline(contacts, pending);
    expect(idsOf(leads?.cards ?? [])).toEqual([9, 3, 5]);
  });

  it('ignora un pendiente cuyo contacto no está en la lista', () => {
    const columns = buildPipeline([contactOf(1)], [followUpOf(1, TODAY), followUpOf(99, TODAY)]);
    expect(columns.flatMap((column) => idsOf(column.cards))).toEqual([1]);
  });

  it('sin seguimientos cargados, todas las tarjetas quedan sin seguimiento', () => {
    const columns = buildPipeline([contactOf(1), contactOf(2, 'cliente')], []);
    expect(columns.flatMap((column) => column.cards.map((card) => card.followUp))).toEqual([
      null,
      null,
    ]);
  });

  it('agrupa y ordena 5000 contactos ficticios en menos de 50 ms (mediana de varias corridas)', () => {
    const contacts = Array.from({ length: 5000 }, (_, index) =>
      contactOf(index + 1, CONTACT_STAGES[index % CONTACT_STAGES.length]),
    );
    const pending = contacts
      .filter((contact) => contact.id % 4 !== 0)
      .map((contact) =>
        followUpOf(
          contact.id,
          contact.id % 7 === 0 ? null : `2026-12-${String((contact.id % 28) + 1).padStart(2, '0')}`,
          contact.id % 5 === 0,
        ),
      );
    buildPipeline(contacts, pending);
    const durations = Array.from({ length: 21 }, () => {
      const start = performance.now();
      buildPipeline(contacts, pending);
      return performance.now() - start;
    }).sort((first, second) => first - second);
    const median = durations[Math.floor(durations.length / 2)] ?? Number.POSITIVE_INFINITY;
    expect(median).toBeLessThan(50);
  });
});

describe('columnas plegadas', () => {
  it('solo ex cliente y perdido empiezan plegadas', () => {
    expect(CONTACT_STAGES.filter(isCollapsedByDefault)).toEqual(['ex_cliente', 'perdido']);
  });

  it('el botón nombra la etapa: Mostrar si está plegada y Ocultar si está desplegada', () => {
    expect(toggleStageLabel('perdido', false)).toBe('Mostrar Perdido');
    expect(toggleStageLabel('ex_cliente', true)).toBe('Ocultar Ex cliente');
  });
});

describe('dropTargetKindFor', () => {
  it.each(CONTACT_STAGES)(
    'desde %s marca como destino solo lo que permite la regla manual',
    (from) => {
      const targets = CONTACT_STAGES.filter((to) => dropTargetKindFor(from, to) === 'target');
      expect(targets).toEqual(allowedNextStages(from, 'manual'));
    },
  );

  it('la columna de origen nunca es destino ni inválida', () => {
    for (const stage of CONTACT_STAGES) {
      expect(dropTargetKindFor(stage, stage)).toBe('origin');
    }
  });

  it('cliente y ex cliente son siempre destino no válido', () => {
    for (const from of CONTACT_STAGES) {
      if (from !== 'cliente') expect(dropTargetKindFor(from, 'cliente')).toBe('invalid');
      if (from !== 'ex_cliente') expect(dropTargetKindFor(from, 'ex_cliente')).toBe('invalid');
    }
  });
});

describe('dropTargetDescription', () => {
  it('describe el destino válido invitando a soltar', () => {
    expect(dropTargetDescription('lead', 'contactado')).toBe('Soltar para mover a Contactado');
  });

  it('describe la columna de origen como la etapa actual', () => {
    expect(dropTargetDescription('lead', 'lead')).toBe('Lead: etapa actual');
  });

  it('describe un destino no válido', () => {
    expect(dropTargetDescription('lead', 'cliente')).toBe('Cliente: destino no válido');
  });
});

describe('dropOutcome', () => {
  it('soltar en la propia columna no hace nada', () => {
    for (const stage of CONTACT_STAGES) {
      expect(dropOutcome(stage, stage)).toEqual({ kind: 'noop' });
    }
  });

  it('soltar en perdido pide confirmación, nunca mueve directo', () => {
    for (const from of ['lead', 'contactado', 'negociando'] as const) {
      expect(dropOutcome(from, 'perdido')).toEqual({ kind: 'confirm-lose' });
    }
  });

  it('soltar en un destino manual válido llama al canal', () => {
    expect(dropOutcome('lead', 'contactado')).toEqual({ kind: 'call' });
    expect(dropOutcome('negociando', 'lead')).toEqual({ kind: 'call' });
    expect(dropOutcome('perdido', 'contactado')).toEqual({ kind: 'call' });
  });

  it('soltar en cliente o ex cliente llama al canal para que explique por qué no se puede', () => {
    expect(dropOutcome('lead', 'cliente')).toEqual({ kind: 'call' });
    expect(dropOutcome('lead', 'ex_cliente')).toEqual({ kind: 'call' });
    expect(dropOutcome('cliente', 'ex_cliente')).toEqual({ kind: 'call' });
  });
});
