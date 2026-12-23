import { type DragEvent, useState } from 'react';

type DragState = { from: number; slot: number };

export function useRowDrag(onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<DragState | null>(null);

  const handleProps = (index: number) => ({
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      const row = event.currentTarget.closest('li');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', String(index));
      if (row) event.dataTransfer.setDragImage(row, 16, 16);
      setDrag({ from: index, slot: index });
    },
    onDragEnd: () => setDrag(null),
  });

  const rowProps = (index: number) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!drag) return;
      event.preventDefault();
      const { top, height } = event.currentTarget.getBoundingClientRect();
      const slot = event.clientY < top + height / 2 ? index : index + 1;
      if (slot !== drag.slot) setDrag({ ...drag, slot });
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!drag) return;
      event.preventDefault();
      const to = drag.slot > drag.from ? drag.slot - 1 : drag.slot;
      setDrag(null);
      if (to !== drag.from) onMove(drag.from, to);
    },
  });

  const rowState = (index: number, count: number) => ({
    'data-dragging': drag?.from === index || undefined,
    'data-drop': dropMark(drag, index, count),
  });

  return { handleProps, rowProps, rowState };
}

function dropMark(drag: DragState | null, index: number, count: number) {
  if (!drag || drag.slot === drag.from || drag.slot === drag.from + 1) return undefined;
  if (drag.slot === index) return 'before';
  return drag.slot === count && index === count - 1 ? 'after' : undefined;
}
