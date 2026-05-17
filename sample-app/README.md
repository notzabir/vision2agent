# Sample Next.js app

Demo site for testing **vision2agent** browser overlay tools (`launch_browser_canvas`, `launch_browser_gesture_canvas`).

## Run

```bash
cd sample-app
npm install   # already done if you just scaffolded
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — Next.js defaults to port **3000**.

## Test with vision2agent

1. Keep `npm run dev` running in this folder.
2. In Cursor, ask your agent:

   > Use launch_browser_gesture_canvas on http://localhost:3000

3. Annotate the navbar, hero, or buttons in the browser window that opens.
4. Click **Submit** in the overlay toolbar.

## What to try annotating

- **Navbar** — logo, links, “Get started” button
- **Hero** — headline, primary/secondary CTAs
- **Feature cards** — one of the three boxes
- **Pricing** — subscribe button

Example prompt after submitting: *“Make the navbar background dark and the hero headline shorter.”*
