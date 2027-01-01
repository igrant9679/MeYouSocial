import { readFileSync } from "node:fs";
import { sharedMap } from "../src/lib/shared-map";

/** What a save must empty is one map for the whole server: `npm run eval:shared-map`. */
let bad = 0, n = 0;
const check = (what: string, ok: boolean) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`); } };

sharedMap<number>("a").set("x", 1);
check("the same name is the same map", sharedMap<number>("a").get("x") === 1);
check("another name is another map", !sharedMap<number>("b").has("x"));
// A second copy of the module, as another bundle has one.
const again = (await import(new URL("../src/lib/shared-map.ts?again", import.meta.url).href)) as typeof import("../src/lib/shared-map");
check("⚠ a second copy of the module sees the same map", again.sharedMap !== sharedMap && again.sharedMap<number>("a").get("x") === 1);
for (const [file, names] of [["settings", ["settings"]], ["workspace-hold", ["holds"]], ["own-key", ["own-key"]], ["search-allowance", ["signed-up"]], ["llm/index", ["language", "has-key"]]] as const)
  check(`lib/${file}.ts keeps what a save must empty there`, names.every((x) => readFileSync(new URL(`../src/lib/${file}.ts`, import.meta.url), "utf8").includes(`("${x}")`)));
console.log(bad ? `shared-map: ${bad} of ${n} failed` : `shared-map: all ${n} passed`);
process.exit(bad ? 1 : 0);
