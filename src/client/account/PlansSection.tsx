import { useState } from 'react';
import { Tag } from '../../renderer/src/components/Tag';
import { Amount } from '../../renderer/src/money/Amount';
import { formatMoney } from '../../renderer/src/money/money-format';
import type { ClientSnapshot, PublishedPlan } from '../../shared/platform/snapshot';
import type { IsoDate } from '../../shared/rules/date';
import { formatDayWithArticle } from '../format';
import { useClientState, useServices } from '../shell/client-context';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { List, Section } from '../ui/Surface';
import { type PlanOffer, planOffers } from './account-view';
import styles from './PlansSection.module.css';

const priceOf = ({ priceCents, currency }: PublishedPlan) => ({
  amountCents: priceCents,
  currency,
});

function OfferState({
  offer,
  today,
  onRequest,
}: {
  offer: PlanOffer;
  today: IsoDate;
  onRequest: () => void;
}) {
  if (offer.isCurrent) return <Tag tone="emphasis">Tu plan</Tag>;
  if (offer.requestedOn) {
    return (
      <Tag tone="info" icon={offer.isWaitingToSend ? 'clock-3' : 'circle-check'}>
        {offer.isWaitingToSend
          ? 'Por enviar'
          : `Pedido ${formatDayWithArticle(offer.requestedOn, today)}`}
      </Tag>
    );
  }
  return (
    <Button
      isCompact
      aria-haspopup="dialog"
      aria-label={`Pedir este plan: ${offer.plan.name}`}
      onClick={onRequest}
    >
      Pedir este plan
    </Button>
  );
}

function RequestSheet({ plan, onClose }: { plan: PublishedPlan; onClose: () => void }) {
  const { store } = useServices();
  const { isOffline } = useClientState();
  const [isSending, setIsSending] = useState(false);

  const request = async () => {
    setIsSending(true);
    try {
      const result = await store.record({
        type: 'plan-request',
        id: crypto.randomUUID(),
        planId: plan.id,
        planName: plan.name,
        requestedAt: new Date().toISOString(),
      });
      onClose();
      if (result !== 'saved') return;
      store.announce(
        isOffline
          ? 'Pedido guardado. Se envía cuando vuelva la conexión.'
          : `Pedido registrado: ${plan.name}.`,
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Sheet
      title={`¿Pedir el plan ${plan.name}?`}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="primary"
            isBlock
            isLarge
            busyLabel={isSending ? 'Enviando…' : null}
            onClick={() => void request()}
          >
            Pedir este plan
          </Button>
          <Button variant="quiet" isBlock onClick={onClose}>
            Ahora no
          </Button>
        </>
      }
    >
      <div className={styles.request}>
        <p>
          Cuesta {formatMoney(priceOf(plan))} al mes. Le avisamos a tu coach para que se pongan de
          acuerdo.
        </p>
        <p className={styles.notice}>
          Aquí no se cobra nada: el pago lo arreglás directamente con tu coach.
        </p>
      </div>
    </Sheet>
  );
}

export function PlansSection({ snapshot, today }: { snapshot: ClientSnapshot; today: IsoDate }) {
  const { events, queue } = useClientState();
  const [requested, setRequested] = useState<PublishedPlan | null>(null);
  const offers = planOffers(snapshot, events, queue, today);
  if (offers.length === 0) return null;
  return (
    <Section title="Planes disponibles">
      <List>
        {offers.map((offer) => (
          <li key={offer.plan.id} className={styles.offer}>
            <div className={styles.plan}>
              <h3>{offer.plan.name}</h3>
              <p>
                <Amount money={priceOf(offer.plan)} /> al mes
              </p>
            </div>
            <OfferState offer={offer} today={today} onRequest={() => setRequested(offer.plan)} />
          </li>
        ))}
      </List>
      {requested && <RequestSheet plan={requested} onClose={() => setRequested(null)} />}
    </Section>
  );
}
