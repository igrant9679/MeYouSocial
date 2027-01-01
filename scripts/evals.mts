/**
 * Every check that needs no database, a few at a time: `npm run evals`. `npm run push` runs it first and stops at a failure:
 * on 2027-01-01 a commit went live with one of its own checks failing, because nothing but a person's eye stood in between.
 * A check belongs here by itself: any `eval:*` script whose file neither names DATABASE_URL nor opens lib/db.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts as Record<string, string>;
const files = Object.entries(scripts).flatMap(([name, run]) => {
  const file = name.startsWith("eval:") ? run.match(/^tsx (scripts\/[\w.-]+\.mts)$/)?.[1] : undefined;
  return file && !/DATABASE_URL|["']\.\.\/src\/lib\/db["']/.test(readFileSync(file, "utf8")) ? [{ name, file }] : [];
});
const LIMIT_MS = 120_000;

/** Its exit code and its last words. No address of a database reaches it: a check that wants one fails here and says so. */
const one = (file: string) => new Promise<{ code: number | null; out: string }>((done) => {
  const child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", file], { env: { ...process.env, DATABASE_URL: "postgres://none:none@localhost:1/none" } });
  let out = "";
  const timer = setTimeout(() => { out += "\n(stopped: no end after two minutes)"; child.kill(); }, LIMIT_MS);
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { out += d; });
  child.on("error", (e) => { out += e.message; });
  child.on("close", (code) => { clearTimeout(timer); done({ code, out: out.trim() }); });
});

const started = Date.now();
const failed: string[] = [];
const queue = [...files];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let f = queue.shift(); f; f = queue.shift()) {
    const r = await one(f.file);
    if (r.code !== 0) { failed.push(f.name); console.error(`✗ ${f.name}\n${r.out.split("\n").slice(-12).map((l) => `    ${l}`).join("\n")}`); }
  }
}));
console.log(`evals: ${failed.length ? `${failed.length} of ${files.length} FAILED (${failed.sort().join(", ")})` : `all ${files.length} passed`} in ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(failed.length || files.length < 80 ? 1 : 0);
