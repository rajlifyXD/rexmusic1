import { readFileSync, writeFileSync } from "node:fs";

// Guarded compatibility patch for the YouTube player bundle used by the solver.
// If upstream changes this source, fail closed rather than patching blindly.
const file = new URL(
  "./node_modules/@distube/ytdl-core/dist/solver/index.js",
  import.meta.url
);
const source = readFileSync(file, "utf8");
const original =
  'const playerUrl = (id) => `${YOUTUBE_ORIGIN}/s/player/${encodeURIComponent(id)}/player_ias.vflset/en_US/base.js`;';
const patched =
  'const playerUrl = (id) => `${YOUTUBE_ORIGIN}/s/player/${encodeURIComponent(id)}/tv-player-ias.vflset/tv-player-ias.js`;';

if (source.includes(patched)) {
  console.log("REX PATCH: TV player fix already applied.");
} else if (source.includes(original)) {
  writeFileSync(file, source.replace(original, patched));
  console.log("REX PATCH: TV player fix applied successfully.");
} else {
  throw new Error("Unexpected ytdl-core solver file. Refusing to modify it.");
}
