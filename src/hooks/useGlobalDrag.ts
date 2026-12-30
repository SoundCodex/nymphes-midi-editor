import { useEffect, useRef } from 'react';

interface GlobalDragOptions {
  onMove: (e: PointerEvent) => void;
  onStop?: () => void;
}

/**
 * Attaches window-level pointer drag listeners and manages body cursor/userSelect
 * safely, including exact listener detachment and automatic cleanup on unmount.
 */
export function useGlobalDrag({ onMove, onStop }: GlobalDragOptions) {
  const activeRef = useRef(false);
  const detachRef = useRef<() => void>(() => {});
  const savedBodyStyleRef = useRef<{ cursor: string; userSelect: string } | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;

  const stop = () => {
    if (!activeRef.current) return;
    activeRef.current = false;
    detachRef.current();
    detachRef.current = () => {};
    if (savedBodyStyleRef.current) {
      document.body.style.cursor = savedBodyStyleRef.current.cursor;
      document.body.style.userSelect = savedBodyStyleRef.current.userSelect;
      savedBodyStyleRef.current = null;
    }
    onStopRef.current?.();
  };

  const stopRef = useRef(stop);
  stopRef.current = stop;

  useEffect(() => {
    return () => {
      stopRef.current();
    };
  }, []);

  const start = (cursor: string) => {
    if (!activeRef.current) {
      savedBodyStyleRef.current = {
        cursor: document.body.style.cursor,
        userSelect: document.body.style.userSelect,
      };
      activeRef.current = true;

      const handleMove = (e: PointerEvent) => {
        if (!activeRef.current) return;
        if (typeof e.buttons === 'number' && (e.buttons & 1) === 0) {
          stopRef.current();
          return;
        }
        onMoveRef.current(e);
      };
      const handleEnd = () => {
        stopRef.current();
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleEnd);
      window.addEventListener('pointercancel', handleEnd);
      window.addEventListener('blur', handleEnd);

      detachRef.current = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleEnd);
        window.removeEventListener('pointercancel', handleEnd);
        window.removeEventListener('blur', handleEnd);
      };
    }
    document.body.style.cursor = cursor;
    document.body.style.userSelect = 'none';
  };

  return { start, stop };
}
