// Prebuild check: what production is built and started with still holds its load-bearing steps (2026-12-14, the owner's
// "move production off railway.json"). The recipe is the Dockerfile; none of this can fail loudly later by itself:
// - without `prisma migrate deploy` before the app, a deploy runs new code on an old database;
// - with another hyperframes version than the renderer's, branded shorts download Chrome at render time or fail;
// - a start command in railway.json is run WITHOUT a shell on a Dockerfile service (docs.railway.com/deployments/
//   start-command), so `a && b` there would hand "&&" to the first program. It must be the one npm command.
//
//   npx tsx scripts/check-image.mts [folder]      (npm run check:image)
import { existsSync, readFileSync } from "node:fs";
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

// Read by Railway until 1 January 2027; gone once its settings are on the dashboard.
const old = read("railway.json");
if (old) {
  const r = JSON.parse(old) as { build?: { builder?: string; buildCommand?: string }; deploy?: { startCommand?: string } };
  need(r.build?.builder === "DOCKERFILE" && !r.build?.buildCommand, "railway.json: the builder must be DOCKERFILE, with no buildCommand");
  need(r.deploy?.startCommand === `npm run ${START}`, `railway.json: startCommand must be exactly "npm run ${START}" (no shell runs it)`);
}

if (problems.length) {
  console.error(`check-image: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("check-image: the image builds the app, carries the renderer's Chrome, and migrates before it starts.");
