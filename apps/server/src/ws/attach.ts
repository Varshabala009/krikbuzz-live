import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import type { Hub } from './hub.js';

/** Largest inbound message; anything bigger is closed by ws with 1009. Clients never need to send. */
export const MAX_INBOUND_BYTES = 1024;

/**
 * Serves /ws on the HTTP server. No Origin check (a missing Origin is allowed, as test
 * clients send none) and no per-IP cap: the socket is public and read-only.
 */
export function attachWebSocket(server: Server, hub: Hub): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_INBOUND_BYTES, perMessageDeflate: false });
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      void hub.handleConnection(ws, url.searchParams);
    });
  });
  return wss;
}
