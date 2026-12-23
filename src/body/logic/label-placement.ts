import { clamp } from './orbit';

export interface LabelPlacement {
  left: number;
  top: number;
  lineLength: number;
  lineAngle: number;
}

const OFFSET_X = 64;
const OFFSET_Y = 58;
const EDGE = 12;

export function placeLabel(
  anchor: { x: number; y: number },
  label: { width: number; height: number },
  stage: { width: number; height: number },
): LabelPlacement {
  const goesRight = anchor.x + OFFSET_X + label.width + EDGE <= stage.width;
  const goesUp = anchor.y - OFFSET_Y - label.height - EDGE >= 0;
  const wantedLeft = goesRight ? anchor.x + OFFSET_X : anchor.x - OFFSET_X - label.width;
  const wantedTop = goesUp ? anchor.y - OFFSET_Y - label.height : anchor.y + OFFSET_Y;
  const left = clamp(wantedLeft, EDGE, Math.max(EDGE, stage.width - label.width - EDGE));
  const top = clamp(wantedTop, EDGE, Math.max(EDGE, stage.height - label.height - EDGE));
  const endX = clamp(anchor.x, left, left + label.width) - anchor.x;
  const endY = top + label.height / 2 - anchor.y;
  return {
    left,
    top,
    lineLength: Math.hypot(endX, endY),
    lineAngle: Math.atan2(endY, endX),
  };
}
