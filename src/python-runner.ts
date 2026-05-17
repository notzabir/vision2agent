import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PYTHON_DIR = path.join(PROJECT_ROOT, 'python');
const WORKER_SCRIPT = path.join(PYTHON_DIR, 'worker.py');

export type WorkerMode = 'screen' | 'audio' | 'multimodal' | 'gesture';

export interface WorkerOptions {
  mode: WorkerMode;
  bridgePort: number;
  monitorIndex?: number;
  cameraIndex?: number | string;
  audioSeconds?: number;
}

function resolvePython(): string {
  return process.env.VISION2AGENT_PYTHON ?? 'python';
}

export function checkPythonDeps(): { ok: boolean; message: string } {
  if (!fs.existsSync(WORKER_SCRIPT)) {
    return { ok: false, message: `Python worker not found at ${WORKER_SCRIPT}` };
  }
  return { ok: true, message: 'ok' };
}

export function spawnWorker(options: WorkerOptions): Promise<{ code: number | null; signal: string | null }> {
  const python = resolvePython();
  const args = [
    WORKER_SCRIPT,
    '--mode',
    options.mode,
    '--bridge-port',
    String(options.bridgePort),
    '--monitor',
    String(options.monitorIndex ?? 0),
    '--camera',
    String(options.cameraIndex ?? (options.mode === 'gesture' ? 'integrated' : '0')),
  ];

  if (options.audioSeconds != null) {
    args.push('--audio-seconds', String(options.audioSeconds));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(python, args, {
      cwd: PYTHON_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    child.stdout?.on('data', (d) => console.error(`[vision2agent:python] ${d}`));
    child.stderr?.on('data', (d) => console.error(`[vision2agent:python] ${d}`));

    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code, signal }));
  });
}
