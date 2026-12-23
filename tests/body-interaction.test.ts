import { describe, expect, it, vi } from 'vitest';
import { clearingAround, isCleared, OPEN_CLEARING } from '../src/body/logic/clearing';
import { touchActionFor } from '../src/body/logic/framing';
import { GestureTracker } from '../src/body/logic/gestures';
import {
  bodyHighlight,
  easeHighlight,
  exerciseRole,
  type Highlight,
  RESTING,
  ROLE_HIGHLIGHTS,
} from '../src/body/logic/highlight';
import { advance, nextKeyPose, speedLabel } from '../src/body/logic/playback';
import { chooseDetail, ResolutionGovernor } from '../src/body/logic/quality';
import { runViewKey } from '../src/body/view-keys';

const createTracker = () => {
  const handlers = {
    onGrab: vi.fn(),
    onRotate: vi.fn(),
    onPinch: vi.fn(),
    onPan: vi.fn(),
    onRelease: vi.fn(),
    onTap: vi.fn(),
  };
  return { tracker: new GestureTracker(handlers), handlers };
};
const finger = (x: number, y: number, time: number, id = 1, isTouch = true) => ({
  id,
  x,
  y,
  time,
  isTouch,
});

describe('gestos', () => {
  it('distingue un toque con temblor de un arrastre', () => {
    const { tracker, handlers } = createTracker();
    tracker.press(finger(100, 100, 0));
    tracker.move(finger(106, 104, 40));
    tracker.lift(finger(106, 104, 120));
    expect(handlers.onTap).toHaveBeenCalledWith(106, 104, true);
    expect(handlers.onRotate).not.toHaveBeenCalled();
  });

  it('un arrastre gira, no toca, y suelta con velocidad', () => {
    const { tracker, handlers } = createTracker();
    tracker.press(finger(0, 0, 0, 1, false));
    for (let step = 1; step <= 6; step += 1)
      tracker.move(finger(step * 10, 0, step * 16, 1, false));
    tracker.lift(finger(60, 0, 98, 1, false));
    expect(handlers.onTap).not.toHaveBeenCalled();
    expect(handlers.onRotate).toHaveBeenCalledWith(10, 0);
    expect(handlers.onRelease.mock.calls[0]?.[0]).toBeGreaterThan(200);
  });

  it('dos dedos acercan sin seleccionar', () => {
    const { tracker, handlers } = createTracker();
    tracker.press(finger(0, 0, 0, 1));
    tracker.press(finger(100, 0, 10, 2));
    tracker.move(finger(200, 0, 30, 2));
    expect(handlers.onPinch).toHaveBeenCalledWith(2, 100, 0);
    tracker.lift(finger(200, 0, 40, 2));
    tracker.lift(finger(0, 0, 50, 1));
    expect(handlers.onTap).not.toHaveBeenCalled();
  });

  it('un gesto cancelado por el navegador no selecciona', () => {
    const { tracker, handlers } = createTracker();
    tracker.press(finger(0, 0, 0));
    tracker.cancel(1);
    expect(tracker.isActive).toBe(false);
    expect(handlers.onTap).not.toHaveBeenCalled();
  });
});

describe('resaltado', () => {
  it('ilumina el elegido, atenúa el resto y abre los que tapan', () => {
    expect(bodyHighlight('rhomboids', 'rhomboids', null).glow).toBe(1);
    expect(bodyHighlight('trapezius-middle', 'rhomboids', null).ghost).toBe(1);
    expect(bodyHighlight('quadriceps', 'rhomboids', null)).toMatchObject({ ghost: 0, glow: 0 });
    expect(bodyHighlight('quadriceps', 'rhomboids', null).dim).toBeGreaterThan(0);
    expect(bodyHighlight('quadriceps', null, 'quadriceps')).toEqual({ ...RESTING, hover: 1 });
  });

  it('diferencia principales y secundarios también con un patrón', () => {
    const primary = ROLE_HIGHLIGHTS[exerciseRole('quadriceps', ['quadriceps'], ['adductors'])];
    const secondary = ROLE_HIGHLIGHTS[exerciseRole('adductors', ['quadriceps'], ['adductors'])];
    expect(primary.stripes).toBe(0);
    expect(secondary.stripes).toBe(1);
    expect(exerciseRole('soleus', ['quadriceps'], [])).toBe('resting');
    expect(secondary.glow).toBeLessThan(primary.glow);
  });

  it('la transición termina', () => {
    let current: Highlight = RESTING;
    let isMoving = true;
    for (let frame = 0; frame < 120 && isMoving; frame += 1) {
      ({ value: current, isMoving } = easeHighlight(current, { ...RESTING, glow: 1 }, 1 / 60));
    }
    expect(isMoving).toBe(false);
    expect(current.glow).toBe(1);
  });
});

describe('reproductor', () => {
  it('avanza en bucle según la velocidad', () => {
    expect(advance(3.9, 0.4, 0.5, 4)).toBeCloseTo(0.1);
    expect(speedLabel(0.25)).toBe('0,25×');
  });

  it('salta entre posiciones clave y da la vuelta', () => {
    expect(nextKeyPose(0, [0, 1.6], 1)).toBe(1.6);
    expect(nextKeyPose(1.6, [0, 1.6], 1)).toBe(0);
    expect(nextKeyPose(0, [0, 1.6], -1)).toBe(1.6);
  });
});

describe('calidad', () => {
  const desktop = { isTouch: false, cores: 16, memoryGigabytes: 16, savesData: false };

  it('elige el nivel según el equipo', () => {
    expect(chooseDetail(desktop)).toBe('high');
    expect(chooseDetail({ ...desktop, cores: 4 })).toBe('medium');
    expect(chooseDetail({ ...desktop, isTouch: true, cores: 8, memoryGigabytes: 4 })).toBe('low');
    expect(chooseDetail({ ...desktop, savesData: true })).toBe('low');
  });

  const feed = (governor: ResolutionGovernor, frameMs: number, windows = 1) => {
    for (let frame = 0; frame < 24 * windows; frame += 1) governor.record(frameMs);
  };

  it('baja la resolución si los cuadros tardan, con un mínimo', () => {
    const governor = new ResolutionGovernor();
    feed(governor, 33);
    expect(governor.scale).toBeLessThan(1);
    feed(governor, 60, 40);
    expect(governor.scale).toBe(0.5);
  });

  it('vuelve a la resolución completa en una pantalla que entrega 17,5 ms', () => {
    const governor = new ResolutionGovernor();
    feed(governor, 33);
    feed(governor, 17.5, 12);
    expect(governor.scale).toBe(1);
  });

  it('unos pocos tirones de la carga no bajan la resolución', () => {
    const governor = new ResolutionGovernor();
    for (let frame = 0; frame < 24; frame += 1) governor.record(frame < 6 ? 120 : 17);
    expect(governor.scale).toBe(1);
  });

  it('espera más cada vez que subir la resolución sale mal', () => {
    const governor = new ResolutionGovernor();
    feed(governor, 33);
    feed(governor, 17, 3);
    feed(governor, 33);
    const lowered = governor.scale;
    feed(governor, 17, 5);
    expect(governor.scale).toBe(lowered);
    feed(governor, 17);
    expect(governor.scale).toBeGreaterThan(lowered);
  });
});

describe('teclado', () => {
  const press = (key: string, extra = {}) => ({
    key,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...extra,
  });

  it('las flechas giran, más y menos acercan, y Escape solo se usa si hay a dónde volver', () => {
    const actions = { turn: vi.fn(), zoom: vi.fn(), leave: vi.fn(() => false) };
    expect(runViewKey(press('ArrowLeft'), actions)).toBe(true);
    expect(actions.turn).toHaveBeenCalledWith(-1, 0);
    expect(runViewKey(press('+'), actions)).toBe(true);
    expect(actions.zoom).toHaveBeenCalledWith(1);
    expect(runViewKey(press('Escape'), actions)).toBe(false);
    expect(runViewKey(press('+', { ctrlKey: true }), actions)).toBe(false);
    expect(runViewKey(press('Tab'), actions)).toBe(false);
  });
});

describe('capas del cuerpo', () => {
  it('en la profunda aparta lo que tapa y deja intacto lo de abajo', () => {
    expect(bodyHighlight('trapezius-middle', null, null, 'deep').ghost).toBe(1);
    expect(bodyHighlight('rhomboids', null, null, 'deep')).toEqual(RESTING);
    expect(bodyHighlight('trapezius-middle', null, null, 'surface')).toEqual(RESTING);
  });

  it('lo apartado sigue apartado al elegir otro músculo y no reacciona al mouse', () => {
    const lifted = bodyHighlight('gastrocnemius', 'rhomboids', 'gastrocnemius', 'deep');
    expect(lifted.ghost).toBe(1);
    expect(lifted.hover).toBe(0);
    expect(bodyHighlight('gastrocnemius', 'rhomboids', null, 'surface').ghost).toBe(0);
  });
});

describe('desplazamiento de la página sobre el cuerpo', () => {
  it('se permite en el encuadre de apertura y se bloquea al acercar', () => {
    expect(touchActionFor(4, 4)).toBe('pan-y');
    expect(touchActionFor(4.3, 4)).toBe('pan-y');
    expect(touchActionFor(3, 4)).toBe('none');
  });
});

describe('claro alrededor del músculo elegido', () => {
  const clearing = clearingAround({ min: [0.05, 1.2, -0.1], max: [0.15, 1.4, 0] });

  it('deja pasar el toque sobre el músculo, en los dos lados', () => {
    expect(isCleared([0.1, 1.3, -0.05], clearing)).toBe(true);
    expect(isCleared([-0.1, 1.3, -0.05], clearing)).toBe(true);
  });

  it('lejos del músculo lo que tapa sigue opaco y se puede tocar', () => {
    expect(isCleared([0.1, 1.05, -0.05], clearing)).toBe(false);
    expect(isCleared([0.1, 1.05, -0.05], OPEN_CLEARING)).toBe(true);
  });
});
