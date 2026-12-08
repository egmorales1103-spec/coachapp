import type { SkippedMembershipSummary } from '../../../shared/charge-generation';
import type { GenerationReportResult } from '../../../shared/ipc';
import type { RuleError } from '../../../shared/result';
import { formatCreatedOn } from '../contacts/contacts-view';

export type GenerationNoticeView = {
  tone: 'error' | 'warning';
  title: string;
  detail: string | null;
  items: { membershipId: number; text: string }[];
};

export const REPORT_UNAVAILABLE_TITLE = 'No se pudo leer el resultado de la generación de cobros.';
export const GENERATION_FAILED_TITLE = 'No se pudieron generar los cobros pendientes.';
export const CLOCK_BEHIND_DETAIL =
  'No se generaron cobros. Revisá la fecha y la hora de Windows; los cobros se generan cuando la fecha vuelva a ser correcta.';
export const SKIPPED_DETAIL =
  'Las demás membresías recibieron sus cobros normalmente. Estas se omiten hasta que se corrijan sus datos.';
export const CLOSE_NOTICE_LABEL = 'Cerrar aviso';
export const REPORT_UNREACHABLE_MESSAGE = 'Cerrá y volvé a abrir la app.';

const REASON_LABELS: Record<string, string> = {
  'date-format': 'fecha de inicio no válida',
  'date-invalid': 'fecha de inicio no válida',
  'day-invalid': 'día de cobro no válido',
  'price-not-integer': 'precio no válido',
  'price-not-positive': 'precio no válido',
  'currency-invalid': 'moneda no válida',
};

function reasonLabel({ code, message }: RuleError): string {
  return REASON_LABELS[code] ?? message;
}

export function skippedMembershipLine({
  contactName,
  planName,
  reasons,
}: SkippedMembershipSummary): string {
  const labels = [...new Set(reasons.map(reasonLabel))];
  return `${contactName} (${planName}): ${labels.join(', ')}`;
}

export function clockBehindTitle(lastSeenOn: string | null): string {
  const base = 'La fecha de la computadora es anterior a la última apertura de la app';
  return lastSeenOn === null ? `${base}.` : `${base} (${formatCreatedOn(lastSeenOn)}).`;
}

export function skippedTitle(count: number): string {
  return count === 1
    ? 'No se generaron los cobros de 1 membresía con datos incompletos.'
    : `No se generaron los cobros de ${count} membresías con datos incompletos.`;
}

export function generationNoticeView(report: GenerationReportResult): GenerationNoticeView | null {
  if (!report.ok) {
    return {
      tone: 'error',
      title: REPORT_UNAVAILABLE_TITLE,
      detail: report.errors[0]?.message ?? null,
      items: [],
    };
  }
  const summary = report.value;
  if (summary === null) return null;
  if (summary.outcome === 'failed') {
    return {
      tone: 'error',
      title: GENERATION_FAILED_TITLE,
      detail: summary.problem?.message ?? null,
      items: [],
    };
  }
  if (summary.outcome === 'clock-behind') {
    return {
      tone: 'warning',
      title: clockBehindTitle(summary.lastSeenOn),
      detail: CLOCK_BEHIND_DETAIL,
      items: [],
    };
  }
  if (summary.skipped.length === 0) return null;
  return {
    tone: 'warning',
    title: skippedTitle(summary.skipped.length),
    detail: SKIPPED_DETAIL,
    items: summary.skipped.map((skipped) => ({
      membershipId: skipped.membershipId,
      text: skippedMembershipLine(skipped),
    })),
  };
}
