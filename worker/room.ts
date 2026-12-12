export class MusicCrateRoom {
  private readonly state: DurableObjectState;
  private readonly sockets = new Set<WebSocket>();

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(request: Request) {
    if (request.method === 'POST' && new URL(request.url).pathname === '/broadcast') {
      this.broadcast(await request.json());
      return new Response('ok');
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    server.accept();
    this.sockets.add(server);
    server.addEventListener('close', () => this.sockets.delete(server));
    server.addEventListener('error', () => this.sockets.delete(server));
    server.send(JSON.stringify({ type: 'connected', message: 'MusicCrate live room connected' }));
    return new Response(null, { status: 101, webSocket: client });
  }

  broadcast(event: unknown) {
    const message = JSON.stringify(event);
    for (const socket of this.sockets) {
      try { socket.send(message); } catch { this.sockets.delete(socket); }
    }
  }
}
