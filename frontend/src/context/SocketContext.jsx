import { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';
import { getToken } from '../lib/api';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!user) {
      setSocket(null);
      setConnected(false);
      return;
    }

    let s;
    try {
      const token = getToken();
      s = io('/', {
        auth: { token },
        transports: ['websocket', 'polling'],
      });

      s.on('connect', () => setConnected(true));
      s.on('disconnect', () => setConnected(false));
      s.on('connect_error', (err) => {
        console.error('Socket connection error:', err?.message ?? err);
        setConnected(false);
      });

      setSocket(s);
    } catch (err) {
      console.error('Failed to initialize socket:', err);
      setSocket(null);
      setConnected(false);
    }

    return () => {
      try {
        s?.disconnect();
      } catch {}
      setSocket(null);
      setConnected(false);
    };
  }, [user]);

  return (
    <SocketContext.Provider value={{ socket, connected }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
