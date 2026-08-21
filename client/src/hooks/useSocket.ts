import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';

const SOCKET_URL = (import.meta as any).env?.VITE_API_URL?.replace('/api', '') || 'http://localhost:5000';

interface JobStateEvent {
  jobId: string;
  queueId: string;
  from: string;
  to: string;
  workerId: string;
  timestamp: string;
}

/**
 * React hook for Socket.io real-time job events.
 *
 * Usage:
 *   useSocket({
 *     onJobStateChanged: (event) => {
 *       // Trigger a data refetch or update local state
 *       refetch();
 *     }
 *   });
 *
 * The hook automatically connects on mount and disconnects on unmount.
 * If the socket connection fails, the existing 3s polling provides a fallback.
 */
export function useSocket(handlers?: {
  onJobStateChanged?: (event: JobStateEvent) => void;
}) {
  const socketRef = useRef<Socket | null>(null);

  const connect = useCallback(() => {
    if (socketRef.current?.connected) return;

    const socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
    });

    socket.on('connect', () => {
      console.log('🔌 Socket.io connected');
    });

    socket.on('job:state_changed', (event: JobStateEvent) => {
      handlers?.onJobStateChanged?.(event);
    });

    socket.on('disconnect', () => {
      console.log('🔌 Socket.io disconnected (polling fallback active)');
    });

    socketRef.current = socket;
  }, [handlers]);

  useEffect(() => {
    connect();

    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [connect]);

  return socketRef.current;
}
