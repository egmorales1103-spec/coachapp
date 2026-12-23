import { placeLabel } from '../logic/label-placement';

export interface LabelElements {
  dot: HTMLElement;
  line: HTMLElement;
  name: HTMLElement;
  hover: HTMLElement;
}

const HOVER_OFFSET = 16;
const px = (value: number): string => `${value.toFixed(1)}px`;

export class MuscleLabel {
  readonly #elements: LabelElements;
  #size = { width: 0, height: 0 };
  #text: string | null = null;

  constructor(elements: LabelElements) {
    this.#elements = elements;
    this.focus(null);
    this.hover(null, 0, 0);
  }

  focus(text: string | null): void {
    const { dot, line, name } = this.#elements;
    this.#text = text;
    if (text !== null) name.textContent = text;
    this.#size = { width: name.offsetWidth, height: name.offsetHeight };
    for (const element of [dot, line, name]) element.dataset.shown = 'false';
  }

  track(anchor: { x: number; y: number }, width: number, height: number, isShown: boolean): void {
    if (this.#text === null) return;
    const { dot, line, name } = this.#elements;
    const { left, top, lineLength, lineAngle } = placeLabel(anchor, this.#size, { width, height });
    dot.style.transform = `translate(${px(anchor.x)}, ${px(anchor.y)})`;
    line.style.transform = `translate(${px(anchor.x)}, ${px(anchor.y)}) rotate(${lineAngle}rad)`;
    line.style.width = px(lineLength);
    name.style.transform = `translate(${px(left)}, ${px(top)})`;
    for (const element of [dot, line, name]) element.dataset.shown = String(isShown);
  }

  hover(text: string | null, x: number, y: number): void {
    const { hover } = this.#elements;
    hover.dataset.shown = String(text !== null);
    if (text === null) return;
    if (hover.textContent !== text) hover.textContent = text;
    hover.style.transform = `translate(${px(x + HOVER_OFFSET)}, ${px(y + HOVER_OFFSET)})`;
  }
}
