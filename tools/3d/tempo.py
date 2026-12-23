from dataclasses import dataclass

import numpy as np
from scipy.integrate import cumulative_simpson


@dataclass
class Moment:
    level: float
    speed: float
    air: float
    turn: float


def ease(t):
    return t * t * t * (t * (6 * t - 15) + 10)


SAMPLES = np.linspace(0, 1, 2001)
STEADY_PACE = cumulative_simpson(ease(np.clip(SAMPLES / 0.42, 0, 1)) * ease(np.clip((1 - SAMPLES) / 0.42, 0, 1)),
                                 x=SAMPLES, initial=0)


def controlled(t):
    return float(np.interp(t, SAMPLES, STEADY_PACE / STEADY_PACE[-1]))


def driven(t):
    return ease(t**0.86)


CURVES = {'steady': ease, 'controlled': controlled, 'driven': driven}


def level_at(timeline, seconds):
    clock, level = 0.0, timeline[-1]['to']
    for step in timeline:
        if seconds <= clock + step['seconds'] + 1e-9:
            progress = float(np.clip((seconds - clock) / step['seconds'], 0, 1))
            return level + (step['to'] - level) * CURVES[step.get('curve', 'steady')](progress)
        clock, level = clock + step['seconds'], step['to']
    return float(timeline[-1]['to'])


def breath_at(timeline, seconds):
    clock, air = 0.0, timeline[-1].get('air', 0)
    for step in timeline:
        target = step.get('air', air)
        if seconds <= clock + step['seconds'] + 1e-9:
            return air + (target - air) * ease(float(np.clip((seconds - clock) / step['seconds'], 0, 1)))
        clock, air = clock + step['seconds'], target
    return air


def read_moment(timeline, seconds, duration):
    step = 0.02
    before, after = level_at(timeline, (seconds - step) % duration), level_at(timeline, (seconds + step) % duration)
    return Moment(level_at(timeline, seconds), (after - before) / (2 * step), breath_at(timeline, seconds),
                  2 * np.pi * seconds / duration)
