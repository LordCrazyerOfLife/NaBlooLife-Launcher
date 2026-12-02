// Builds www/packs.json (the content packs and verified mods the game offers) from the game's own source.
//   node tools/gen-packs.mjs ../NaBlooLife-Overhaul
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const game = process.argv[2] || "../NaBlooLife-Overhaul";
const out = [];
for (const [file, kind] of [["scripts/tools/content-packs.js", "pack"], ["scripts/tools/modloader.js", "mod"]]) {
  const t = readFileSync(join(game, file), "utf8");
  const re = /\{\s*id:\s*"([^"]+)",\s*name:\s*"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(t))) {
    const rest = t.slice(m.index, m.index + 2500), end = rest.indexOf("\n    },");
    const block = end > 0 ? rest.slice(0, end) : rest;
    const d = /desc:\s*"((?:[^"\\]|\\.)*)"/.exec(block);
    let desc = d ? JSON.parse('"' + d[1] + '"') : "";
    if (desc.length > 170) desc = desc.slice(0, 167).replace(/\s+\S*$/, "") + "…";
    if (!out.some((x) => x.id === m[1])) out.push({ id: m[1], name: JSON.parse('"' + m[2] + '"'), desc, kind });
  }
}
writeFileSync(new URL("../www/packs.json", import.meta.url), JSON.stringify({ packs: out }, null, 1) + "\n");
console.log(out.length, "entries:", out.filter((x) => x.kind === "mod").map((x) => x.id).join(", "), "+", out.filter((x) => x.kind === "pack").length, "content packs");
