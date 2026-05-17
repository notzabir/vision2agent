"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { REPO_URL } from "@/lib/site";

const mcpConfig = `{
  "mcpServers": {
    "vision2agent": {
      "command": "node",
      "args": ["C:/path/to/vision2agent/dist/index.js"]
    }
  }
}`;

const installSteps = `git clone ${REPO_URL}.git
cd vision2agent
npm install
npm run setup:python
npm run build`;

function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-black/50">
      {label && (
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2">
          <span className="font-mono text-xs text-muted">{label}</span>
          <Button variant="ghost" size="sm" onClick={copy} className="h-8 gap-1.5">
            {copied ? <Check className="h-3.5 w-3.5 text-teal" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      )}
      <pre className="overflow-x-auto p-4 font-mono text-sm leading-relaxed text-foreground/90">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export default function Install() {
  return (
    <section id="install" className="py-24">
      <div className="mx-auto max-w-6xl px-6">
        <div className="mb-12 text-center">
          <Badge className="mb-4">Getting started</Badge>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Add to your workspace
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-muted">
            Set up vision2agent in Cursor in under a minute.
          </p>
        </div>

        <Tabs defaultValue="cursor" className="mx-auto max-w-3xl">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="cursor">Cursor</TabsTrigger>
            <TabsTrigger value="claude">Claude Desktop</TabsTrigger>
            <TabsTrigger value="manual">Manual</TabsTrigger>
          </TabsList>

          <TabsContent value="cursor">
            <div className="space-y-6">
              <div>
                <h3 className="mb-2 font-semibold">1. Build the server</h3>
                <CodeBlock code={installSteps} label="terminal" />
              </div>
              <div>
                <h3 className="mb-2 font-semibold">2. Add to .cursor/mcp.json</h3>
                <p className="mb-3 text-sm text-muted">
                  Use forward slashes and an absolute path to your{" "}
                  <code className="text-teal">dist/index.js</code>.
                </p>
                <CodeBlock code={mcpConfig} label=".cursor/mcp.json" />
              </div>
              <div>
                <h3 className="mb-2 font-semibold">3. Try it in chat</h3>
                <CodeBlock
                  code="Use vision2agent launch_browser_gesture_canvas on http://localhost:3000"
                  label="prompt"
                />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="claude">
            <p className="mb-4 text-sm text-muted">
              Add the same JSON block to your Claude Desktop MCP config file (location varies by OS).
            </p>
            <CodeBlock code={mcpConfig} label="claude_desktop_config.json" />
          </TabsContent>

          <TabsContent value="manual">
            <div className="space-y-4 text-sm text-muted">
              <p>
                <strong className="text-foreground">Browser:</strong> Open{" "}
                <code className="text-teal">http://127.0.0.1:9742</code> after launching a canvas tool — not port 3000 directly.
              </p>
              <p>
                <strong className="text-foreground">CLI:</strong>{" "}
                <code>npm run browser-gesture</code> for quick testing without MCP.
              </p>
              <p>
                <strong className="text-foreground">Python:</strong> Required for screen canvas, audio, and desktop gestures.
              </p>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </section>
  );
}
