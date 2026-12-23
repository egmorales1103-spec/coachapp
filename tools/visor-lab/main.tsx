import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/renderer/src/styles/tokens.css';
import '../../src/renderer/src/styles/base.css';
import './lab.css';
import { BodyViewer, ExerciseViewer } from '../../src/body';
import { findMuscle, type MuscleId } from '../../src/shared/platform/muscles';
import { exposeMetrics } from './metrics';
import { exposeVisibility } from './visibility-hook';

const options = new URLSearchParams(window.location.search);
const exerciseId = options.get('ejercicio');
const firstMuscle = findMuscle(options.get('musculo') ?? '')?.id ?? null;

function BodyLab() {
  const [muscle, setMuscle] = useState<MuscleId | null>(firstMuscle);
  return <BodyViewer selectedMuscle={muscle} onSelectMuscle={setMuscle} />;
}

function Lab() {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <main className="lab">
      <div className="lab-stage" data-kind={exerciseId ? 'exercise' : 'body'}>
        {isOpen && (exerciseId ? <ExerciseViewer exerciseId={exerciseId} /> : <BodyLab />)}
      </div>
      <button type="button" className="lab-toggle" onClick={() => setIsOpen((value) => !value)}>
        Montar o desmontar
      </button>
    </main>
  );
}

const container = document.getElementById('root');
if (!container) throw new Error('Falta el contenedor del laboratorio');
exposeMetrics();
exposeVisibility();
createRoot(container).render(
  <StrictMode>
    <Lab />
  </StrictMode>,
);
