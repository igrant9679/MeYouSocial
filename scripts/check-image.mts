// Prebuild check: what production is built and started with still holds its load-bearing steps (2026-12-14, the owner's
// "move production off railway.json"). The recipe is the Dockerfile; none of this can fail loudly later by itself:
// - without `prisma migrate deploy` before the app, a deploy runs new code on an old database;
// - with another hyperframes version than the renderer's, branded shorts download Chrome at render time or fail;
// - a face fetched from Google while building makes every deploy wait on Google (a passing fault there failed a build on 2026-12-31);
// - a railway.json beats the dashboard until 1 January 2027 and is ignored after it, so what it says would change by itself.
//
//   npx tsx scripts/check-image.mts [folder]      (npm run check:image)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, ".."));
const read = (f: string) => (existsSync(path.join(root, f)) ? readFileSync(path.join(root, f), "utf8") : "");
const START = "start:production";
const problems: string[] = [];
const need = (ok: boolean, what: string) => { if (!ok) problems.push(what); };

// Comments out, and lines that continue joined: what Docker runs.
const docker = read("Dockerfile").replace(/\r/g, "").replace(/^\s*#.*\n/gm, "").replace(/\\\n\s*/g, " ");
need(docker !== "", "Dockerfile is gone: Railway would guess how to build and start the app");
if (docker) {
  need(new RegExp(`^CMD \\["npm", "run", "${START}"\\]\\s*$`, "m").test(docker), `Dockerfile: the last command must be CMD ["npm", "run", "${START}"]`);
  need(!/^ENTRYPOINT/m.test(docker), "Dockerfile: an ENTRYPOINT would be put in front of the start command");
  need(/^RUN npm run build\b/m.test(docker), "Dockerfile: the app is never built (RUN npm run build)");
  need(/test -s \/app\/\.chrome-path/.test(docker), "Dockerfile: a build without Chrome must fail (test -s /app/.chrome-path)");
  const want = read("src/lib/branded-video/local-render.ts").match(/HF_VERSION = "([^"]+)"/)?.[1];
  const used = [...docker.matchAll(/hyperframes@([\w.-]+)/g)].map((m) => m[1]);
  need(!!want && used.length > 0 && used.every((v) => v === want), `Dockerfile installs Chrome with hyperframes ${[...new Set(used)].join(", ") || "(none)"}, the renderer runs ${want ?? "(not found)"} (HF_VERSION in src/lib/branded-video/local-render.ts)`);
}

const scripts = (JSON.parse(read("package.json") || "{}") as { scripts?: Record<string, string> }).scripts ?? {};
const steps = (scripts[START] ?? "").split("&&").map((s) => s.trim());
need(steps.join(" | ") === "prisma migrate deploy | npm run db:seed | next start", `package.json "${START}" must run the migrations, then the seed, then the app; it says: ${scripts[START] ?? "(nothing)"}`);

// Railway ignores these files from 1 January 2027, and until then they silently beat the dashboard.
for (const f of ["railway.json", "railway.toml", "nixpacks.toml"]) need(!existsSync(path.join(root, f)), `${f} is back: the recipe is the Dockerfile, the health check and restart policy are on the service's Settings page on Railway`);

// The faces are files of the app (src/app/fonts): a build asks nobody for them.
const walk = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])) : []);
for (const f of walk(path.join(root, "src")).filter((f) => /\.(tsx?|css)$/.test(f))) {
  need(!/from\s+["']next\/font\/google["']|@import[^;]*fonts\.googleapis/.test(readFileSync(f, "utf8")), `${path.relative(root, f)} fetches a font from Google while building: put the files in src/app/fonts (next/font/local)`);
}

if (problems.length) {
  console.error(`check-image: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("check-image: the image builds the app, carries the renderer's Chrome, and migrates before it starts.");
