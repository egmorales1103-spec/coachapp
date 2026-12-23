export interface ViewKeyActions {
  turn: (horizontal: number, vertical: number) => void;
  zoom: (direction: 1 | -1) => void;
  leave: () => boolean;
}

interface KeyPress {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export function runViewKey(press: KeyPress, { turn, zoom, leave }: ViewKeyActions): boolean {
  if (press.altKey || press.ctrlKey || press.metaKey) return false;
  switch (press.key) {
    case 'ArrowLeft':
      turn(-1, 0);
      return true;
    case 'ArrowRight':
      turn(1, 0);
      return true;
    case 'ArrowUp':
      turn(0, 1);
      return true;
    case 'ArrowDown':
      turn(0, -1);
      return true;
    case '+':
    case '=':
      zoom(1);
      return true;
    case '-':
    case '_':
      zoom(-1);
      return true;
    case 'Escape':
      return leave();
    default:
      return false;
  }
}
