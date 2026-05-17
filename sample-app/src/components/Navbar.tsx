import Link from "next/link";

const links = [
  { href: "#features", label: "Features" },
  { href: "#pricing", label: "Pricing" },
  { href: "#about", label: "About" },
];

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-slate-300/90 bg-slate-100/95 backdrop-blur-md">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="text-lg font-bold tracking-tight text-slate-900">
          AcmeUI
        </Link>
        <ul className="hidden items-center gap-8 md:flex">
          {links.map((l) => (
            <li key={l.href}>
              <a
                href={l.href}
                className="text-sm font-semibold text-slate-900 hover:text-slate-950"
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <span className="flex items-center gap-3">
          <button
            type="button"
            className="hidden rounded-lg px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-200/80 sm:inline-flex"
          >
            Log in
          </button>
          <button
            type="button"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
          >
            Get started
          </button>
        </span>
      </nav>
    </header>
  );
}
