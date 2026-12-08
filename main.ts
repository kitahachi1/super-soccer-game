// Super Soccer — make.fun bounty entrypoint (Node 22, no dependencies).
// When run with `node main.ts`, it writes the playable game into out/
// by copying the static game files from game/ — fully offline, no network.
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root: string = dirname(fileURLToPath(import.meta.url));
const srcDir: string = join(root, "game");
const outDir: string = join(root, "out");
const files: string[] = ["index.html", "style.css", "game.js"];

mkdirSync(outDir, { recursive: true });

for (const file of files) {
  const src: string = join(srcDir, file);
  const dest: string = join(outDir, file);
  if (!existsSync(src)) {
    console.error(`Missing source file: ${src}`);
    process.exit(1);
  }
  copyFileSync(src, dest);
  const size: number = statSync(dest).size;
  console.log(`Copied ${file} -> out/${file} (${size} bytes)`);
}

console.log("Super Soccer build complete. Open out/index.html in a desktop browser to play.");
console.log("Files written to out/: " + files.join(", "));
