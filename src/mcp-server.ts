import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startHttpBridge, stopHttpBridge, getBridgePort } from './http-bridge.js';
import { startBrowserProxy, stopBrowserProxy } from './browser-proxy.js';
import { clearState, getState, waitForState } from './state-store.js';
import { spawnWorker, checkPythonDeps } from './python-runner.js';
import { openBrowser } from './utils/browser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INSTRUCTIONS_PATH = path.resolve(__dirname, '..', 'prompts', 'agent-instructions.txt');

function readPrompt(fallback: string): string {
  try {
    if (fs.existsSync(INSTRUCTIONS_PATH)) {
      return fs.readFileSync(INSTRUCTIONS_PATH, 'utf-8');
    }
  } catch {
    /* use fallback */
  }
  return fallback;
}

function buildResponse(state: Awaited<ReturnType<typeof waitForState>>) {
  const parts: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: 'image/png' }> = [];

  const meta = {
    timestamp: state.timestamp,
    mode: state.mode,
    transcript: state.transcript ?? null,
    audioPath: state.audioPath ?? null,
    annotationCount: state.annotations?.length ?? 0,
    screenSize: state.screenSize ?? state.viewportSize ?? null,
    targetUrl: state.targetUrl ?? null,
    domNodeCount: state.domNodes?.length ?? 0,
  };

  parts.push({
    type: 'text',
    text: `${readPrompt('Analyze the screenshot and voice instructions, then implement the requested changes.')}\n\n## Session metadata\n\`\`\`json\n${JSON.stringify(meta, null, 2)}\n\`\`\``,
  });

  if (state.transcript) {
    parts.push({
      type: 'text',
      text: `## Voice instruction (transcript)\n\n${state.transcript}`,
    });
  }

  if (state.annotatedScreenshot) {
    const shot = state.annotatedScreenshot;
    const mimeMatch = shot.match(/^data:(image\/\w+);base64,/);
    const mimeType = (mimeMatch?.[1] === 'image/jpeg' ? 'image/jpeg' : 'image/png') as 'image/png' | 'image/jpeg';
    parts.push({
      type: 'image',
      data: shot.replace(/^data:image\/\w+;base64,/, ''),
      mimeType,
    });
  }

  return { content: parts };
}

function depsError() {
  const check = checkPythonDeps();
  return {
    content: [
      {
        type: 'text' as const,
        text: `❌ Python setup required.\n\n1. Run: \`npm run setup:python\` in the vision2agent project folder\n2. Ensure Python 3.10+ is on PATH (or set VISION2AGENT_PYTHON)\n\nDetails: ${check.message}`,
      },
    ],
    isError: true,
  };
}

const DEFAULT_BROWSER_PORT = 9742;

async function runBrowserSession(
  targetUrl: string,
  opts: { gestureMode?: boolean; port?: number; cameraLabel?: string; cameraDeviceId?: string }
) {
  const port = opts.port ?? DEFAULT_BROWSER_PORT;
  clearState();

  try {
    try {
      const checkUrl = targetUrl.replace('://localhost', '://127.0.0.1');
      await fetch(checkUrl);
    } catch (err: unknown) {
      const cause = err as { cause?: { code?: string } };
      if (cause.cause?.code === 'ECONNREFUSED') {
        return {
          content: [
            {
              type: 'text' as const,
              text: `❌ Connection refused to ${targetUrl}. Start your dev server first (e.g. localhost:3000, localhost:5173).`,
            },
          ],
          isError: true,
        };
      }
    }

    const proxyUrl = await startBrowserProxy({
      targetUrl,
      port,
      gestureMode: opts.gestureMode ?? false,
      cameraLabel: opts.cameraLabel,
      cameraDeviceId: opts.cameraDeviceId,
    });
    await openBrowser(proxyUrl);
    const state = await waitForState();
    stopBrowserProxy();
    return buildResponse(state);
  } catch (err) {
    stopBrowserProxy();
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: 'text' as const, text: `❌ Browser session ended: ${message}` }],
      isError: true,
    };
  }
}

async function runSession(
  mode: 'screen' | 'audio' | 'multimodal' | 'gesture',
  opts: {
    monitorIndex?: number;
    cameraIndex?: number;
    port?: number;
    audioSeconds?: number;
  }
) {
  const check = checkPythonDeps();
  if (!check.ok) return depsError();

  const bridgePort = opts.port ?? 9750;
  await startHttpBridge(bridgePort);
  clearState();

  const workerPromise = spawnWorker({
    mode,
    bridgePort: getBridgePort(),
    monitorIndex: opts.monitorIndex,
    cameraIndex: opts.cameraIndex,
    audioSeconds: opts.audioSeconds,
  });

  try {
    const state = await waitForState();
    await workerPromise;
    return buildResponse(state);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: 'text' as const, text: `❌ Session ended: ${message}` }],
      isError: true,
    };
  }
}

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: 'vision2agent',
    version: '0.1.0',
  });

  server.tool(
    'launch_screen_canvas',
    'Capture the screen and open an OpenCV annotation window. Draw rectangles, circles, arrows, and freehand strokes on top of the screenshot. Press Enter to submit annotated image to the agent. Blocks until submission.',
    {
      monitorIndex: z
        .number()
        .optional()
        .describe('Which monitor to capture (0 = primary). Default 0.'),
      port: z.number().optional().describe('Local HTTP bridge port (default 9750)'),
    },
    async ({ monitorIndex, port }) => runSession('screen', { monitorIndex, port })
  );

  server.tool(
    'record_audio_instruction',
    'Record a voice instruction from the microphone, transcribe it, and return the text to the agent. Optional max duration in seconds. Blocks until you finish recording (Space to start/stop in the audio UI).',
    {
      audioSeconds: z
        .number()
        .optional()
        .describe('Max recording length in seconds (default 120)'),
      port: z.number().optional(),
    },
    async ({ audioSeconds, port }) => runSession('audio', { audioSeconds, port })
  );

  server.tool(
    'launch_browser_canvas',
    'Proxy your local dev URL and inject a drawing overlay on the live page. Use mouse to annotate (Draw mode) or interact with the page (Interact mode). Submit sends annotated screenshot + DOM hints to the agent. Blocks until submission.',
    {
      targetUrl: z.string().describe('Local dev server URL, e.g. http://localhost:3000'),
      port: z.number().optional().describe('Proxy port (default 9742)'),
    },
    async ({ targetUrl, port }) => runBrowserSession(targetUrl, { port, gestureMode: false })
  );

  server.tool(
    'launch_browser_gesture_canvas',
    'Browser overlay on your dev page + hand gesture drawing via webcam (MediaPipe in-browser). Pinch to draw on the live site, thumbs up to submit. Blocks until submission.',
    {
      targetUrl: z.string().describe('Local dev server URL, e.g. http://localhost:3000'),
      port: z.number().optional(),
      cameraLabel: z
        .string()
        .optional()
        .describe(
          'Prefer a webcam whose name contains this text (e.g. "Integrated", "USB"). Skips virtual cams like Lenovo Avatar.'
        ),
    },
    async ({ targetUrl, port, cameraLabel }) =>
      runBrowserSession(targetUrl, { port, gestureMode: true, cameraLabel })
  );

  server.tool(
    'launch_gesture_canvas',
    'Capture the screen and annotate using hand gestures via webcam. MediaPipe tracks your hand: pinch to draw, point to move, peace sign to undo, open palm to change color, thumbs up (hold) to submit. Blocks until submission.',
    {
      monitorIndex: z.number().optional().describe('Monitor to capture (0 = primary)'),
      cameraIndex: z.number().optional().describe('Webcam device index (default 0)'),
      port: z.number().optional(),
    },
    async ({ monitorIndex, cameraIndex, port }) =>
      runSession('gesture', { monitorIndex, cameraIndex, port })
  );

  server.tool(
    'launch_multimodal_session',
    'Combined workflow: capture screen, annotate with OpenCV, and record a voice instruction. Returns annotated screenshot plus transcript. Best for "circle this button and say move it left".',
    {
      monitorIndex: z.number().optional(),
      audioSeconds: z.number().optional(),
      port: z.number().optional(),
    },
    async ({ monitorIndex, audioSeconds, port }) =>
      runSession('multimodal', { monitorIndex, audioSeconds, port })
  );

  server.tool(
    'get_session_state',
    'Return the last submitted session (screenshot, transcript, annotations) without opening a new UI.',
    {},
    async () => {
      const state = getState();
      if (!state) {
        return {
          content: [
            {
              type: 'text',
              text: '❌ No session state yet. Call launch_browser_canvas, launch_browser_gesture_canvas, launch_screen_canvas, launch_gesture_canvas, record_audio_instruction, or launch_multimodal_session first.',
            },
          ],
          isError: true,
        };
      }
      return buildResponse(state);
    }
  );

  process.on('SIGINT', () => {
    stopHttpBridge();
    stopBrowserProxy();
  });

  return server;
}
