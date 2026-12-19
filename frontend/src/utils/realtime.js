import { getWebSocketUrl } from '../api';

export function createRealtimeClient({ onEvent, onStatusChange }) {
  let ws = null;
  let closedByUser = false;
  let reconnectTimer = null;
  let heartbeatTimer = null;
  let retryDelay = 1000;
  let status = 'offline';

  const setStatus = (next) => {
    if (status === next) return;
    status = next;
    if (onStatusChange) onStatusChange(next);
  };

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (closedByUser) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return;
    }
    setStatus('reconnecting');
    const wait = Math.min(20000, retryDelay);
    retryDelay = Math.min(20000, Math.round(retryDelay * 1.6));
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      connect();
    }, wait);
  };

  const connect = () => {
    if (closedByUser) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = getWebSocketUrl();
    if (!url) {
      setStatus('offline');
      return;
    }

    setStatus(retryDelay > 1000 ? 'reconnecting' : 'connecting');
    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      retryDelay = 1000;
      setStatus('connected');
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send('ping');
          } catch {
            // ignore
          }
        }
      }, 25000);
    };

    ws.onmessage = (evt) => {
      if (!evt?.data || evt.data === 'pong') return;
      try {
        const msg = JSON.parse(evt.data);
        if (msg && msg.type && msg.type !== 'pong') {
          if (onEvent) onEvent(msg);
        }
      } catch {
        // ignore non-json
      }
    };

    ws.onerror = () => {
      // onclose will trigger reconnect
    };

    ws.onclose = (evt) => {
      clearTimers();
      ws = null;
      if (closedByUser) {
        setStatus('offline');
        return;
      }
      // Auth revoked / invalid token
      if (evt?.code === 4401) {
        setStatus('offline');
        return;
      }
      scheduleReconnect();
    };
  };

  const handleOnline = () => {
    if (closedByUser) return;
    retryDelay = 1000;
    connect();
  };

  const handleOffline = () => {
    setStatus('offline');
  };

  const handleVisibility = () => {
    if (closedByUser) return;
    if (document.visibilityState === 'visible') {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        retryDelay = 1000;
        connect();
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }

  connect();

  return {
    send(payload) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      try {
        ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    },
    reconnectNow() {
      retryDelay = 1000;
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
      connect();
    },
    destroy() {
      closedByUser = true;
      clearTimers();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
    },
  };
}
