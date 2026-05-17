"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Code2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { REPO_URL } from "@/lib/site";

function TypingTerminal() {
  const command = 'node dist/index.js  # vision2agent MCP';
  const [text, setText] = useState("");
  const [charIndex, setCharIndex] = useState(0);

  useEffect(() => {
    if (charIndex <= command.length) {
      const timeout = setTimeout(() => {
        setText(command.slice(0, charIndex));
        setCharIndex((i) => i + 1);
      }, 45);
      return () => clearTimeout(timeout);
    }
    const reset = setTimeout(() => {
      setText("");
      setCharIndex(0);
    }, 3500);
    return () => clearTimeout(reset);
  }, [charIndex, command.length]);

  return (
    <div className="border-gradient glow-teal mx-auto mt-14 max-w-xl overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2 border-b border-white/[0.06] bg-black/40 px-4 py-3">
        <span className="h-3 w-3 rounded-full bg-rose/80" />
        <span className="h-3 w-3 rounded-full bg-amber/80" />
        <span className="h-3 w-3 rounded-full bg-teal/80" />
        <span className="ml-2 font-mono text-xs text-muted">vision2agent</span>
      </div>
      <pre className="overflow-x-auto p-5 font-mono text-sm leading-relaxed">
        <span className="text-teal">$</span>{" "}
        <span className="text-foreground">{text}</span>
        <span className="animate-pulse text-violet">▌</span>
      </pre>
    </div>
  );
}

export default function Hero() {
  return (
    <section className="relative overflow-hidden pt-32 pb-24">
      <div className="pointer-events-none absolute inset-0 grid-bg" />
      <motion.div
        className="pointer-events-none absolute -left-32 top-20 h-96 w-96 rounded-full bg-teal/20 blur-[120px]"
        animate={{ opacity: [0.4, 0.7, 0.4] }}
        transition={{ duration: 8, repeat: Infinity }}
      />
      <motion.div
        className="pointer-events-none absolute -right-32 top-40 h-80 w-80 rounded-full bg-violet/25 blur-[100px]"
        animate={{ opacity: [0.3, 0.6, 0.3] }}
        transition={{ duration: 10, repeat: Infinity, delay: 1 }}
      />

      <div className="relative mx-auto max-w-6xl px-6 text-center">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <Badge className="mb-6 gap-1.5">
            <Sparkles className="h-3 w-3" />
            Open source MCP server
          </Badge>
        </motion.div>

        <motion.h1
          className="text-4xl font-bold tracking-tight sm:text-6xl lg:text-7xl"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
        >
          <span className="text-gradient">Draw. Speak. Gesture.</span>
          <br />
          <span className="text-foreground">Your agent ships it.</span>
        </motion.h1>

        <motion.p
          className="mx-auto mt-6 max-w-2xl text-lg text-muted sm:text-xl"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          Annotate localhost in the browser, capture your screen with OpenCV, add voice
          instructions, or control drawing with hand gestures — all over MCP for Cursor
          and compatible agents.
        </motion.p>

        <motion.div
          className="mt-10 flex flex-wrap items-center justify-center gap-4"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.3 }}
        >
          <Button size="lg" asChild>
            <Link href="#install">
              Add MCP Server
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
          <Button variant="outline" size="lg" asChild>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Code2 className="h-4 w-4" />
              View on GitHub
            </a>
          </Button>
        </motion.div>

        <TypingTerminal />
      </div>
    </section>
  );
}
