import { Tag, type TagTone } from '../../renderer/src/components/Tag';
import type { ChargeStatus } from '../../shared/rules/billing';

type VisibleStatus = Exclude<ChargeStatus, 'anulado'>;

const TAGS: Record<
  VisibleStatus,
  { tone: TagTone; icon: 'circle-alert' | 'clock-3' | 'circle-check'; label: string }
> = {
  vencido: { tone: 'danger', icon: 'circle-alert', label: 'Vencido' },
  pendiente: { tone: 'info', icon: 'clock-3', label: 'Pendiente' },
  pagado: { tone: 'success', icon: 'circle-check', label: 'Pagado' },
};

export function ChargeTag({ status }: { status: VisibleStatus }) {
  const { tone, icon, label } = TAGS[status];
  return (
    <Tag tone={tone} icon={icon}>
      {label}
    </Tag>
  );
}
