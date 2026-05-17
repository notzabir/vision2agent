import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "vision2agent — Draw, Speak, Gesture. Your agent ships it.",
  description:
    "Open source MCP server: annotate localhost, capture screens with OpenCV, voice instructions, and hand gestures for Cursor and AI coding agents.",
  openGraph: {
    title: "vision2agent",
    description: "Multimodal visual feedback for AI coding agents via MCP.",
    type: "website",
    url: "https://github.com/notzabir/vision2agent",
  },
  authors: [{ name: "Md Ahnaf Al Zabir", url: "https://github.com/notzabir" }],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full scroll-smooth`}
    >
      <body className="min-h-full bg-background text-foreground antialiased">
        {children}
      </body>
    </html>
  );
}
