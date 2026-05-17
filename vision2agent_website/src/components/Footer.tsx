import Link from "next/link";
import { Eye } from "lucide-react";
import { DEVELOPER_NAME, GITHUB_PROFILE_URL, REPO_URL } from "@/lib/site";

export default function Footer() {
  return (
    <footer className="border-t border-white/[0.06] bg-surface/30 py-12">
      <div className="mx-auto max-w-6xl px-6">
        <div className="flex flex-col items-center justify-between gap-6 sm:flex-row">
          <div className="flex items-center gap-2 text-sm text-muted">
            <Eye className="h-4 w-4 text-teal" />
            <span>
              vision<span className="text-teal">2</span>agent
            </span>
            <span className="text-white/20">·</span>
            <span>MIT License</span>
          </div>
          <div className="flex gap-6 text-sm text-muted">
            <Link href="#features" className="hover:text-foreground">
              Features
            </Link>
            <Link href="#install" className="hover:text-foreground">
              Install
            </Link>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground"
            >
              GitHub
            </a>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center gap-2 border-t border-white/[0.06] pt-8 text-center">
          <p className="text-xs text-muted/80">
            Open source MCP · Node.js · OpenCV · MediaPipe
          </p>
          <p className="text-sm text-muted">
            Developed by{" "}
            <a
              href={GITHUB_PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-teal transition-colors hover:text-teal/80"
            >
              {DEVELOPER_NAME}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
