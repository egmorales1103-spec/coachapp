import { describe, expect, it } from 'vitest';
import {
  CLOCK_BEHIND_DETAIL,
  dismissGenerationNotice,
  GENERATION_FAILED_TITLE,
  type GenerationNoticeState,
  generationNoticeView,
  NO_GENERATION_NOTICE,
  REPORT_UNAVAILABLE_TITLE,
  receiveGenerationReport,
  SKIPPED_DETAIL,
  skippedMembershipLine,
  visibleGenerationNotice,
} from '../src/renderer/src/charge-generation/generation-notice-view';
import type {
  ChargeGenerationSummary,
  SkippedMembershipSummary,
} from '../src/shared/charge-generation';
import type { GenerationReportResult } from '../src/shared/ipc';
import { ok } from '../src/shared/result';

const cleanSummary: ChargeGenerationSummary = {
  outcome: 'generated',
  today: '2027-02-10',
  lastSeenOn: '2027-02-09',
  skipped: [],
  problem: null,
};

const anaSkipped: SkippedMembershipSummary = {
  membershipId: 4,
  contactName: 'Ana',
  planName: 'Plan mensual',
  reasons: [{ code: 'date-invalid', message: 'La fecha no existe en el calendario.' }],
};

const oldStartSkipped: SkippedMembershipSummary = {
  membershipId: 7,
  contactName: 'Carla',
  planName: 'Plan mensual',
  reasons: [
    {
      code: 'date-out-of-range',
      message:
        'La fecha está fuera del rango que acepta la app: el año tiene que estar entre 2000 y 2100.',
    },
  ],
};

const luisSkipped: SkippedMembershipSummary = {
  membershipId: 9,
  contactName: 'Luis',
  planName: 'Trimestral',
  reasons: [
    { code: 'day-invalid', message: 'El día de la membresía debe ser un entero entre 1 y 31.' },
    { code: 'price-not-integer', message: 'El precio debe ser un número entero de céntimos.' },
    { code: 'price-not-positive', message: 'El precio debe ser mayor que cero.' },
  ],
};

describe('generationNoticeView, sin problemas', () => {
  it('no muestra aviso cuando todo se generó', () => {
    expect(generationNoticeView(ok(cleanSummary))).toBeNull();
  });

  it('no muestra aviso cuando todavía no hay informe', () => {
    expect(generationNoticeView(ok(null))).toBeNull();
  });
});

describe('generationNoticeView, membresías omitidas', () => {
  it('una omitida aparece con contacto, plan y motivo', () => {
    expect(generationNoticeView(ok({ ...cleanSummary, skipped: [anaSkipped] }))).toEqual({
      tone: 'warning',
      title: 'No se generaron los cobros de 1 membresía con datos incompletos.',
      detail: SKIPPED_DETAIL,
      items: [{ membershipId: 4, text: 'Ana (Plan mensual): fecha de inicio no válida' }],
    });
  });

  it('una fecha de inicio fuera de rango usa su propia etiqueta, no el código', () => {
    expect(generationNoticeView(ok({ ...cleanSummary, skipped: [oldStartSkipped] }))).toMatchObject(
      {
        items: [{ membershipId: 7, text: 'Carla (Plan mensual): fecha de inicio fuera de rango' }],
      },
    );
  });

  it('varias omitidas aparecen todas, sin repetir motivos', () => {
    const view = generationNoticeView(ok({ ...cleanSummary, skipped: [anaSkipped, luisSkipped] }));
    expect(view?.title).toBe('No se generaron los cobros de 2 membresías con datos incompletos.');
    expect(view?.items).toEqual([
      { membershipId: 4, text: 'Ana (Plan mensual): fecha de inicio no válida' },
      { membershipId: 9, text: 'Luis (Trimestral): día de cobro no válido, precio no válido' },
    ]);
  });

  it('un motivo sin etiqueta conocida usa el mensaje de la regla', () => {
    expect(
      skippedMembershipLine({
        ...anaSkipped,
        reasons: [{ code: 'otro', message: 'Motivo nuevo.' }],
      }),
    ).toBe('Ana (Plan mensual): Motivo nuevo.');
  });
});

describe('generationNoticeView, reloj y fallas', () => {
  it('el reloj retrocedido muestra la fecha de la última apertura', () => {
    const view = generationNoticeView(
      ok({
        ...cleanSummary,
        outcome: 'clock-behind',
        today: '2027-04-30',
        lastSeenOn: '2027-05-01',
      }),
    );
    expect(view).toEqual({
      tone: 'warning',
      title: `La fecha de la computadora es anterior a la última apertura de la app (1 may 2027).`,
      detail: CLOCK_BEHIND_DETAIL,
      items: [],
    });
  });

  it('el reloj retrocedido sin fecha guardada no inventa una', () => {
    const view = generationNoticeView(
      ok({ ...cleanSummary, outcome: 'clock-behind', lastSeenOn: null }),
    );
    expect(view?.title).toBe(
      'La fecha de la computadora es anterior a la última apertura de la app.',
    );
  });

  it('la falla de la generación es un error con el mensaje del informe', () => {
    const problem = { code: 'generation-failed', message: 'No se pudieron generar los cobros.' };
    expect(
      generationNoticeView(ok({ ...cleanSummary, outcome: 'failed', lastSeenOn: null, problem })),
    ).toEqual({
      tone: 'error',
      title: GENERATION_FAILED_TITLE,
      detail: problem.message,
      items: [],
    });
  });

  it('si no se pudo leer el informe lo dice', () => {
    expect(
      generationNoticeView({
        ok: false,
        errors: [{ code: 'generation-report-unavailable', message: 'Cerrá y volvé a abrir.' }],
      }),
    ).toEqual({
      tone: 'error',
      title: REPORT_UNAVAILABLE_TITLE,
      detail: 'Cerrá y volvé a abrir.',
      items: [],
    });
  });
});

const failedWith = (code: string): GenerationReportResult =>
  ok({
    ...cleanSummary,
    outcome: 'failed',
    lastSeenOn: null,
    problem: { code, message: 'No se pudieron generar los cobros.' },
  });
const fileLocked = failedWith('generation-failed');
const lastSeenInvalid = failedWith('last-seen-invalid');
const clockBehind = ok({
  ...cleanSummary,
  outcome: 'clock-behind' as const,
  lastSeenOn: '2027-05-01',
  problem: { code: 'clock-behind', message: 'Reloj.' },
});
const withSkipped = (...skipped: SkippedMembershipSummary[]) => ok({ ...cleanSummary, skipped });

const receiveAll = (state: GenerationNoticeState, ...reports: GenerationReportResult[]) =>
  reports.reduce(receiveGenerationReport, state);

const closedAfter = (report: GenerationReportResult) =>
  dismissGenerationNotice(receiveGenerationReport(NO_GENERATION_NOTICE, report));

describe('aviso cerrado', () => {
  it('se ve hasta que el coach lo cierra', () => {
    const state = receiveGenerationReport(NO_GENERATION_NOTICE, fileLocked);
    expect(visibleGenerationNotice(state)?.title).toBe(GENERATION_FAILED_TITLE);
    expect(visibleGenerationNotice(dismissGenerationNotice(state))).toBeNull();
  });

  it('la misma falla repetida cada minuto lo deja cerrado', () => {
    const state = receiveAll(closedAfter(fileLocked), fileLocked, fileLocked, fileLocked);
    expect(visibleGenerationNotice(state)).toBeNull();
  });

  it('otra falla lo hace reaparecer', () => {
    const state = receiveAll(closedAfter(fileLocked), lastSeenInvalid);
    expect(visibleGenerationNotice(state)?.tone).toBe('error');
  });

  it('falla, después sin problemas y otra vez la misma falla: reaparece', () => {
    const recovered = receiveAll(closedAfter(fileLocked), ok(cleanSummary));
    expect(visibleGenerationNotice(recovered)).toBeNull();
    const state = receiveAll(recovered, fileLocked);
    expect(visibleGenerationNotice(state)?.title).toBe(GENERATION_FAILED_TITLE);
  });

  it('el reloj atrasado repetido lo deja cerrado', () => {
    const state = receiveAll(closedAfter(clockBehind), clockBehind, clockBehind);
    expect(visibleGenerationNotice(state)).toBeNull();
  });

  it('las mismas omitidas lo dejan cerrado', () => {
    const state = receiveAll(
      closedAfter(withSkipped(anaSkipped)),
      withSkipped({ ...anaSkipped, contactName: 'Ana' }),
    );
    expect(visibleGenerationNotice(state)).toBeNull();
  });

  it('una omitida más lo hace reaparecer con todas', () => {
    const state = receiveAll(
      closedAfter(withSkipped(anaSkipped)),
      withSkipped(anaSkipped, luisSkipped),
    );
    expect(visibleGenerationNotice(state)?.items).toHaveLength(2);
  });

  it('la misma omitida con otro motivo lo hace reaparecer', () => {
    const state = receiveAll(
      closedAfter(withSkipped(anaSkipped)),
      withSkipped({ ...anaSkipped, reasons: luisSkipped.reasons }),
    );
    expect(visibleGenerationNotice(state)).not.toBeNull();
  });

  it('cerrar sin informe no cambia nada', () => {
    expect(dismissGenerationNotice(NO_GENERATION_NOTICE)).toBe(NO_GENERATION_NOTICE);
  });
});
