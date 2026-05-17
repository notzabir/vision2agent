import { Navbar } from "@/components/Navbar";

const features = [
  {
    title: "Fast setup",
    description: "Spin up a demo page in seconds to test vision2agent annotations.",
  },
  {
    title: "Clear targets",
    description: "Navbar, hero, and cards are easy to circle and describe to your agent.",
  },
  {
    title: "Local only",
    description: "Runs on localhost — perfect for vision2agent browser overlays.",
  },
];

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        <section className="border-b border-slate-100 bg-gradient-to-b from-indigo-50 to-white px-6 py-20">
          <div className="mx-auto max-w-6xl text-center">
            <p className="mb-4 text-sm font-semibold uppercase tracking-widest text-indigo-600">
              vision2agent sample
            </p>
            <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
              Annotate this page with your agent
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
              Circle the navbar, hero, or buttons — then ask Cursor to change colors, copy, or
              layout. Start this app with{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-sm">npm run dev</code>.
            </p>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                className="rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
              >
                Primary CTA
              </button>
              <button
                type="button"
                className="rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                Secondary
              </button>
            </div>
          </div>
        </section>

        <section id="features" className="px-6 py-20">
          <div className="mx-auto max-w-6xl">
            <h2 className="text-center text-2xl font-bold text-slate-900">Features</h2>
            <div className="mt-12 grid gap-8 sm:grid-cols-3">
              {features.map((f) => (
                <article
                  key={f.title}
                  className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                >
                  <h3 className="font-semibold text-slate-900">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="bg-slate-50 px-6 py-20">
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <h2 className="text-xl font-bold text-slate-900">Pro plan</h2>
            <p className="mt-2 text-4xl font-bold text-indigo-600">
              $19<span className="text-base font-normal text-slate-500">/mo</span>
            </p>
            <button
              type="button"
              className="mt-6 w-full rounded-lg bg-slate-900 py-3 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Subscribe
            </button>
          </div>
        </section>

        <footer id="about" className="border-t border-slate-200 px-6 py-10 text-center text-sm text-slate-500">
          Sample app for vision2agent · edit{" "}
          <code className="text-slate-700">sample-app/src/app/page.tsx</code>
        </footer>
      </main>
    </>
  );
}
