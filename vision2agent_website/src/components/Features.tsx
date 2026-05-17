"use client";

import { motion } from "framer-motion";
import {
  Mic,
  Hand,
  Monitor,
  Layers,
  Globe,
  Zap,
  Camera,
  MessageSquare,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const features = [
  {
    icon: Globe,
    title: "Browser overlay",
    description:
      "Proxy your dev server at 127.0.0.1:9742. Draw on the live UI with html2canvas capture and DOM hints for the agent.",
    className: "md:col-span-2 md:row-span-2",
    glow: "glow-teal",
  },
  {
    icon: Mic,
    title: "Voice instructions",
    description:
      "Speak after you annotate — transcript ships with the screenshot in one MCP response.",
    className: "",
    glow: "glow-violet",
  },
  {
    icon: Hand,
    title: "Hand gestures",
    description:
      "Pinch to draw, palm to change color, thumbs up to submit — in browser or desktop OpenCV.",
    className: "",
    glow: "",
  },
  {
    icon: Monitor,
    title: "Screen canvas",
    description: "Annotate any monitor with OpenCV — not limited to browser tabs.",
    className: "",
    glow: "",
  },
  {
    icon: Layers,
    title: "Multimodal sessions",
    description:
      "Combine screen draw + voice in a single submission via launch_multimodal_session.",
    className: "md:col-span-2",
    glow: "",
  },
  {
    icon: Camera,
    title: "Webcam aware",
    description:
      "Integrated camera picker skips virtual cams when possible. check-camera CLI for diagnostics.",
    className: "",
    glow: "",
  },
  {
    icon: MessageSquare,
    title: "Cursor-ready",
    description:
      "stdio MCP tools block until you submit — agent gets .last-session.json + image.",
    className: "",
    glow: "",
  },
  {
    icon: Zap,
    title: "CLI testing",
    description:
      "npm run browser-gesture and npm run gesture work without invoking MCP from chat.",
    className: "",
    glow: "",
  },
];

export default function Features() {
  return (
    <section id="features" className="relative py-24">
      <div className="mx-auto max-w-6xl px-6">
        <div className="mb-14 text-center">
          <Badge variant="violet" className="mb-4">
            Features
          </Badge>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            More than draw-on-canvas
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-muted">
            vision2agent extends visual MCP feedback with voice, gestures, and desktop
            capture — one toolkit for browser and native workflows.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3 md:auto-rows-[minmax(140px,auto)]">
          {features.map((f, i) => (
            <motion.div
              key={f.title}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.05 }}
              className={f.className}
            >
              <Card className={`h-full transition-colors hover:border-teal/20 ${f.glow}`}>
                <CardHeader>
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 ring-1 ring-white/10">
                    <f.icon className="h-5 w-5 text-teal" />
                  </div>
                  <CardTitle>{f.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <CardDescription>{f.description}</CardDescription>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
