/**
 * Build the OneClient browser port with Bun's bundler.
 *
 * The output is intentionally plain: web/dist/index.html + main.js + styles.css
 * and the public folder, so the bridge and the static server can both serve it
 * without a framework runtime.
 */
import { cp, mkdir, rm } from "node:fs/promises";

const OUT = "web/dist";

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const started = performance.now();
const result = await Bun.build({
  entrypoints: ["web/src/main.tsx"],
  outdir: OUT,
  target: "browser",
  format: "esm",
  splitting: false,
  minify: false,
  sourcemap: "linked",
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

await cp("web/public", OUT, { recursive: true });
await cp("web/index.html", `${OUT}/index.html`);

const styles = await Promise.all(
  [
    "web/src/styles.css",
    "web/src/oneclient.css",
    "web/src/oneclient-pages.css",
    "web/src/oneclient-hub.css",
    "web/src/oneclient-auth.css",
  ].map((path) =>
    Bun.file(path).text(),
  ),
);
await Bun.write(`${OUT}/styles.css`, styles.join("\n"));

const ms = Math.round(performance.now() - started);
console.log(`Built web/dist in ${ms} ms (${result.outputs.length} output(s))`);
for (const output of result.outputs) {
  console.log(`  ${output.path.replace(process.cwd(), "").replace(/^[\\/]/, "")}  ${(output.size / 1024).toFixed(1)} KB`);
}
