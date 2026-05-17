import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import httpProxy from 'http-proxy';
import { setState, cancelWait, type SessionState } from './state-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OVERLAY_DIR = path.join(PROJECT_ROOT, 'overlay');
const V2A_PREFIX = '/__v2a__';

const MIME: Record<string, string> = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.tflite': 'application/octet-stream',
};

const EXT_CDN_PREFIX = `${V2A_PREFIX}/ext/cdn/`;
const EXT_MODEL_PREFIX = `${V2A_PREFIX}/ext/model/`;

function proxyHttpsAsset(upstreamUrl: string, res: http.ServerResponse, redirectLeft = 5): void {
  https
    .get(upstreamUrl, (proxyRes) => {
      const code = proxyRes.statusCode || 0;
      if (code >= 300 && code < 400 && proxyRes.headers.location && redirectLeft > 0) {
        const next = proxyRes.headers.location.startsWith('http')
          ? proxyRes.headers.location
          : new URL(proxyRes.headers.location, upstreamUrl).href;
        proxyHttpsAsset(next, res, redirectLeft - 1);
        return;
      }
      const headers: Record<string, string | number> = {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400',
      };
      if (proxyRes.headers['content-type']) {
        headers['Content-Type'] = proxyRes.headers['content-type'];
      }
      res.writeHead(code || 200, headers);
      proxyRes.pipe(res);
    })
    .on('error', (err) => {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end(err.message);
    });
}

let server: http.Server | null = null;
let passProxy: httpProxy.Server | null = null;
let htmlProxy: httpProxy.Server | null = null;
let activeTarget = '';
let lastProxyErrorLog = 0;

export interface BrowserProxyOptions {
  targetUrl: string;
  port: number;
  gestureMode?: boolean;
  cameraLabel?: string;
  cameraDeviceId?: string;
}

function buildInjection(
  options: Pick<BrowserProxyOptions, 'gestureMode' | 'cameraLabel' | 'cameraDeviceId'> & {
    devOrigin: string;
    proxyPort: number;
  }
): string {
  const proxyOrigin = `http://127.0.0.1:${options.proxyPort}`;
  const cfg = JSON.stringify({
    gesture: options.gestureMode ?? false,
    voice: true,
    cameraLabel: options.cameraLabel ?? '',
    cameraDeviceId: options.cameraDeviceId ?? '',
    devOrigin: options.devOrigin,
    proxyOrigin,
    proxyPort: options.proxyPort,
  });
  return [
    `<script>window.__V2A_CONFIG__=${cfg};</script>`,
    `<script src="${V2A_PREFIX}/hmr-bypass.js"></script>`,
    `<link rel="stylesheet" href="${V2A_PREFIX}/overlay.css">`,
    `<link rel="stylesheet" href="${V2A_PREFIX}/voice-ui.css">`,
    `<script type="module" src="${V2A_PREFIX}/overlay.js?v=5"></script>`,
  ].join('\n');
}

function logProxyError(err: Error): void {
  if (/expected http/i.test(err.message)) return;
  const now = Date.now();
  if (now - lastProxyErrorLog < 15000) return;
  lastProxyErrorLog = now;
  console.error('[vision2agent] Proxy error:', err.message);
}

function saveSessionArtifacts(payload: SessionState): void {
  const metaPath = path.join(PROJECT_ROOT, '.last-session.json');
  const imgPath = path.join(PROJECT_ROOT, '.last-session.jpg');

  if (payload.annotatedScreenshot?.startsWith('data:')) {
    const match = payload.annotatedScreenshot.match(/^data:image\/\w+;base64,(.+)$/);
    if (match) {
      fs.writeFileSync(imgPath, Buffer.from(match[1], 'base64'));
    }
  }

  const meta = {
    timestamp: payload.timestamp,
    mode: payload.mode,
    targetUrl: payload.targetUrl,
    transcript: payload.transcript,
    annotationCount: payload.annotations?.length ?? 0,
    viewportSize: payload.viewportSize,
    domNodes: payload.domNodes,
    screenshotFile: '.last-session.jpg',
  };

  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
}

function shouldInjectHtml(req: http.IncomingMessage): boolean {
  const url = (req.url || '/').split('?')[0];
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (url.startsWith(V2A_PREFIX)) return false;
  if (url.startsWith('/api/')) return false;
  if (url.startsWith('/_next/static') || url.startsWith('/_next/image')) return false;
  if (req.headers['rsc'] === '1' || req.headers['next-router-prefetch']) return false;
  if (/\.[a-z0-9]+$/i.test(url) && !url.endsWith('.html')) return false;
  const accept = req.headers.accept || '';
  return accept.includes('text/html') || accept.includes('*/*') || url === '/';
}

export function startBrowserProxy(options: BrowserProxyOptions): Promise<string> {
  const { targetUrl, port, gestureMode = false, cameraLabel, cameraDeviceId } = options;
  const safeTarget = targetUrl.replace('://localhost', '://127.0.0.1');
  activeTarget = targetUrl;
  const injection = buildInjection({
    gestureMode,
    cameraLabel,
    cameraDeviceId,
    devOrigin: safeTarget,
    proxyPort: port,
  });

  return new Promise((resolve, reject) => {
    if (server) {
      stopBrowserProxy();
    }

    // Passthrough proxy — assets, HMR, API (no body buffering)
    passProxy = httpProxy.createProxyServer({
      target: safeTarget,
      changeOrigin: true,
      ws: true,
      xfwd: true,
    });

    // HTML-only proxy — inject overlay script into document responses
    htmlProxy = httpProxy.createProxyServer({
      target: safeTarget,
      changeOrigin: true,
      selfHandleResponse: true,
      xfwd: true,
    });

    htmlProxy.on('proxyReq', (proxyReq) => {
      proxyReq.setHeader('Accept-Encoding', 'identity');
    });

    htmlProxy.on('proxyRes', (proxyRes, _req, res) => {
      const contentType = proxyRes.headers['content-type'] || '';
      const isHtml = contentType.includes('text/html');
      const chunks: Buffer[] = [];
      proxyRes.on('data', (c: Buffer) => chunks.push(c));
      proxyRes.on('end', () => {
        let body = Buffer.concat(chunks);
        const headers = { ...proxyRes.headers };
        delete headers['content-length'];
        delete headers['content-encoding'];
        delete headers['content-security-policy'];
        delete headers['content-security-policy-report-only'];

        if (isHtml) {
          let html = body.toString('utf-8');
          const marker = '<div id="v2a-root" data-v2a-root="1"></div>';
          if (/<body[^>]*>/i.test(html)) {
            html = html.replace(/<body([^>]*)>/i, `<body$1>${marker}`);
          }
          if (html.includes('</head>')) {
            html = html.replace('</head>', `${injection}\n</head>`);
          } else {
            html = injection + html;
          }
          body = Buffer.from(html, 'utf-8');
        }

        res.writeHead(proxyRes.statusCode || 200, headers);
        res.end(body);
      });
    });

    const onProxyError = (err: Error, _req: unknown, res: unknown) => {
      logProxyError(err);
      if (res && typeof res === 'object' && 'writeHead' in res && !(res as http.ServerResponse).headersSent) {
        (res as http.ServerResponse).writeHead(502, { 'Content-Type': 'text/plain' });
        (res as http.ServerResponse).end('vision2agent proxy error');
      }
    };

    passProxy.on('error', onProxyError);
    htmlProxy.on('error', onProxyError);

    server = http.createServer((req, res) => {
      const url = req.url || '/';

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        });
        res.end();
        return;
      }

      if (url === `${V2A_PREFIX}/capture` && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          try {
            const body = Buffer.concat(chunks).toString('utf-8');
            const payload = JSON.parse(body) as SessionState;
            payload.timestamp = new Date().toISOString();
            payload.targetUrl = activeTarget;

            saveSessionArtifacts(payload);

            setState(payload);
            res.writeHead(200, {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
            });
            res.end(JSON.stringify({ success: true, saved: true }));
            console.error('[vision2agent] ✅ Capture saved — session ready for Cursor agent');
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[vision2agent] Capture parse error:', msg);
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: msg }));
          }
        });
        return;
      }

      if (url === `${V2A_PREFIX}/close` && req.method === 'POST') {
        cancelWait('User closed the vision2agent browser session');
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(JSON.stringify({ success: true }));
        return;
      }

      if (url.startsWith(EXT_CDN_PREFIX)) {
        const pathPart = decodeURIComponent(url.slice(EXT_CDN_PREFIX.length).split('?')[0]);
        proxyHttpsAsset(`https://cdn.jsdelivr.net/npm/${pathPart}`, res);
        return;
      }

      if (url.startsWith(EXT_MODEL_PREFIX)) {
        const pathPart = decodeURIComponent(url.slice(EXT_MODEL_PREFIX.length).split('?')[0]);
        proxyHttpsAsset(`https://storage.googleapis.com/mediapipe-models/${pathPart}`, res);
        return;
      }

      if (url.startsWith(V2A_PREFIX + '/')) {
        const rel = url.slice(V2A_PREFIX.length).split('?')[0].split('#')[0];
        const filePath = path.join(OVERLAY_DIR, rel);
        const ext = path.extname(filePath);
        fs.readFile(filePath, (err, data) => {
          if (err) {
            res.writeHead(404);
            res.end('Not found');
            return;
          }
          res.writeHead(200, {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-cache',
          });
          res.end(data);
        });
        return;
      }

      delete req.headers['accept-encoding'];

      if (shouldInjectHtml(req)) {
        htmlProxy!.web(req, res);
      } else {
        passProxy!.web(req, res);
      }
    });

    // HMR uses dev port directly (hmr-bypass.js) — ignore leftover upgrade attempts on the proxy.
    server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => {});
      if (req.url && /\/_next\/|turbopack|webpack-hmr/i.test(req.url)) {
        socket.destroy();
        return;
      }
      passProxy!.ws(req, socket, head);
    });

    server.listen(port, '127.0.0.1', () => {
      const proxyUrl = `http://127.0.0.1:${port}`;
      console.error(`[vision2agent] Browser proxy ${proxyUrl} → ${safeTarget} (gesture=${gestureMode})`);
      resolve(proxyUrl);
    });

    server.on('error', reject);
  });
}

export function stopBrowserProxy(): void {
  if (server) {
    server.closeAllConnections?.();
    server.close();
    server = null;
  }
  passProxy = null;
  htmlProxy = null;
}
