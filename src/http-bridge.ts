import http from 'node:http';
import { setState, cancelWait, type SessionState } from './state-store.js';

const DEFAULT_PORT = 9750;

let server: http.Server | null = null;
let activePort = DEFAULT_PORT;

export function getBridgePort(): number {
  return activePort;
}

export async function startHttpBridge(port = DEFAULT_PORT): Promise<number> {
  if (server) return activePort;

  activePort = port;

  server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/submit') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body) as SessionState;
          setState(payload);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/cancel') {
      cancelWait('User cancelled the vision2agent session');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, port: activePort }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve, reject) => {
    server!.listen(port, '127.0.0.1', () => resolve());
    server!.on('error', reject);
  });

  return activePort;
}

export function stopHttpBridge(): void {
  if (server) {
    server.close();
    server = null;
  }
}
