import { useEffect, useRef, useCallback } from 'react';

/**
 * Custom hook for polling data at a fixed interval.
 * Automatically cleans up on unmount.
 */
export function usePolling(callback: () => void, intervalMs: number = 3000, enabled: boolean = true) {
  const savedCallback = useRef(callback);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return;

    // Immediately call once
    savedCallback.current();

    const id = setInterval(() => {
      savedCallback.current();
    }, intervalMs);

    return () => clearInterval(id);
  }, [intervalMs, enabled]);
}
