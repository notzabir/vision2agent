import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 9750;
const PYTHON = process.env.VISION2AGENT_PYTHON ?? 'python';
const WORKER = path.join(ROOT, 'python', 'worker.py');

const bridge = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/submit') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const state = JSON.parse(body);
      res.end(JSON.stringify({ ok: true }));
      bridge.close();
      const out = path.join(ROOT, '.last-session.json');
      import('node:fs').then((fs) => {
        fs.writeFileSync(out, JSON.stringify(state, null, 2));
        console.error(`[vision2agent] Submitted. Session saved to ${out}`);
        process.exit(0);
      });
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

await new Promise((r) => bridge.listen(PORT, '127.0.0.1', r));
console.error('[vision2agent] Screen canvas opening — annotate, then press Enter to submit (Esc to cancel).');

const child = spawn(PYTHON, [WORKER, '--mode', 'screen', '--bridge-port', String(PORT)], {
  cwd: path.join(ROOT, 'python'),
  stdio: 'inherit',
});

child.on('close', (code) => {
  if (code !== 0) {
    console.error(`[vision2agent] Worker exited with code ${code}`);
    bridge.close();
    process.exit(code ?? 1);
  }
});
