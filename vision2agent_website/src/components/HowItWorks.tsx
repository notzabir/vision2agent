"use client";

import { motion } from "framer-motion";
import { Download, Pencil, Bot } from "lucide-react";
import { Badge } from "@/components/ui/badge";

const steps = [
  {
    num: "01",
    icon: Download,
    title: "Install & connect",
    description:
      "Clone vision2agent, run npm install && npm run build, then add the MCP server to Cursor via .cursor/mcp.json.",
  },
  {
    num: "02",
    icon: Pencil,
    title: "Annotate your app",
    description:
      "Launch browser overlay on localhost:3000 (open 127.0.0.1:9742). Draw, speak, or use gestures — then submit.",
  },
  {
    num: "03",
    icon: Bot,
    title: "Agent implements",
    description:
      "MCP returns screenshot, DOM hints, and transcript. Your agent edits code to match your visual intent.",
  },
];

export default function HowItWorks() {
  return (
    <section id="how-it-works" className="border-y border-white/[0.06] bg-surface/50 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <div className="mb-14 text-center">
          <Badge variant="rose" className="mb-4">
            Workflow
          </Badge>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">How it works</h2>
          <p className="mx-auto mt-4 max-w-xl text-muted">
            Three steps from sketch to shipped code.
          </p>
        </div>

        <div className="grid gap-8 md:grid-cols-3">
          {steps.map((step, i) => (
            <motion.div
              key={step.num}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1 }}
              className="relative rounded-2xl border border-white/[0.08] bg-surface-elevated/60 p-8"
            >
              <span className="font-mono text-5xl font-bold text-white/[0.06]">{step.num}</span>
              <div className="mt-4 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-teal/20 to-violet/20 ring-1 ring-white/10">
                <step.icon className="h-6 w-6 text-teal" />
              </div>
              <h3 className="mt-6 text-xl font-semibold">{step.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-muted">{step.description}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
