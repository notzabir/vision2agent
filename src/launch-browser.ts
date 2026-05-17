/**
 * CLI launcher for browser overlay (mouse or gesture mode).
 * Usage: node dist/launch-browser.js http://localhost:3000 --gesture
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startBrowserProxy, stopBrowserProxy } from './browser-proxy.js';
import { clearState, waitForState } from './state-store.js';
import { openBrowser } from './utils/browser.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetUrl = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3000';
const gestureMode = process.argv.includes('--gesture');
const cameraIdx = process.argv.indexOf('--camera');
const cameraLabel = cameraIdx >= 0 ? process.argv[cameraIdx + 1] : undefined;

async function main() {
  try {
    const checkUrl = targetUrl.replace('://localhost', '://127.0.0.1');
    await fetch(checkUrl);
  } catch (err: unknown) {
    const cause = err as { cause?: { code?: string } };
    if (cause.cause?.code === 'ECONNREFUSED') {
      console.error(`❌ Nothing running at ${targetUrl}`);
      console.error('   Start the sample app: cd sample-app && npm run dev');
      process.exit(1);
    }
  }

  clearState();
  const proxyUrl = await startBrowserProxy({
    targetUrl,
    port: 9742,
    gestureMode,
    cameraLabel,
  });
  console.error(`[vision2agent] ${proxyUrl} → ${targetUrl}`);
  if (gestureMode) {
    console.error('[vision2agent] 📷 Webcam: use ONLY the URL above (127.0.0.1). Allow Camera when prompted.');
    console.error('   Camera test page: http://127.0.0.1:9742/__v2a__/cam-test.html');
    console.error('   If browser cam keeps failing: npm run gesture  (OpenCV desktop, no browser)');
  }
  console.error('[vision2agent] 1) Annotate  2) Done → Speak  3) Say your changes');
  console.error(`\n   ▶ OPEN THIS URL: ${proxyUrl}\n`);
  await openBrowser(proxyUrl);

  const state = await waitForState();
  stopBrowserProxy();

  console.error('\n[vision2agent] ✅ Session saved to project folder.');
  console.error('   - .last-session.json (transcript + metadata)');
  console.error('   - .last-session.jpg (annotated screenshot)\n');
  console.error('👉 In Cursor chat, say exactly:\n');
  console.error('   "Apply my vision2agent feedback from .last-session.json and .last-session.jpg"\n');
  if (state.transcript && state.transcript !== '(no speech detected)') {
    console.error(`   Voice note: "${state.transcript.slice(0, 120)}${state.transcript.length > 120 ? '…' : ''}"\n`);
  } else {
    console.error('   (No voice captured — use the text box next time or speak after the Listening screen appears)\n');
  }

  console.error('Press Enter to close this launcher…');
  await new Promise<void>((resolve) => {
    process.stdin.resume();
    process.stdin.once('data', () => resolve());
  });
}

main().catch((err) => {
  stopBrowserProxy();
  console.error('[vision2agent]', err instanceof Error ? err.message : err);
  process.exit(1);
});
