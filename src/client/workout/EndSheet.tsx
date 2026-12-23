import { useServices } from '../shell/client-context';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { plannedSets, type WorkoutSession } from './workout-session';

interface EndSheetProps {
  session: WorkoutSession;
  onClose: () => void;
}

export function EndSheet({ session, onClose }: EndSheetProps) {
  const { store } = useServices();
  const done = session.sets.length;
  const hasSets = done > 0;
  const end = () => {
    onClose();
    void (hasSets ? store.applyToWorkout({ type: 'end-early' }) : store.discardWorkout());
  };
  return (
    <Sheet
      title={hasSets ? '¿Terminar aquí?' : '¿Salir sin entrenar?'}
      onClose={onClose}
      footer={
        <>
          <Button variant="danger" isBlock onClick={end}>
            {hasSets ? 'Terminar' : 'Salir sin guardar'}
          </Button>
          <Button isBlock onClick={onClose}>
            Seguir entrenando
          </Button>
        </>
      }
    >
      <p>
        {hasSets
          ? `Hiciste ${done} de ${plannedSets(session.entries)} series. Lo hecho se guarda y tu coach lo va a ver así.`
          : 'Todavía no registraste ninguna serie, así que no hay nada que guardar.'}
      </p>
    </Sheet>
  );
}
