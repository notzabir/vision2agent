import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 9750;
const PYTHON = process.env.VISION2AGENT_PYTHON ?? 'python';

const bridge = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/submit') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      const fs = await import('node:fs');
      const out = path.join(ROOT, '.last-session.json');
      fs.writeFileSync(out, body);
      res.end(JSON.stringify({ ok: true }));
      bridge.close();
      console.error(`[vision2agent] Gesture session saved to ${out}`);
      process.exit(0);
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

await new Promise((r) => bridge.listen(PORT, '127.0.0.1', r));
console.error('[vision2agent] Hand gesture canvas — see terminal for gesture help.');

const camIdx = process.argv.indexOf('--camera');
const camera = camIdx >= 0 ? process.argv[camIdx + 1] : 'integrated';

spawn(
  PYTHON,
  [
    path.join(ROOT, 'python', 'worker.py'),
    '--mode',
    'gesture',
    '--bridge-port',
    String(PORT),
    '--camera',
    camera,
  ],
  { cwd: path.join(ROOT, 'python'), stdio: 'inherit' }
).on('close', (code) => {
  bridge.close();
  process.exit(code ?? 0);
});
