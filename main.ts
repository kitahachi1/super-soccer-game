// Super Soccer — make.fun bounty entrypoint (Node 22, no dependencies).
// When run with `node main.ts`, it writes the playable game into out/
// by copying the static game files from game/ — fully offline, no network.
import { chmodSync, copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root: string = dirname(fileURLToPath(import.meta.url));
const srcDir: string = join(root, "game");
// In the make.fun grader the repository is mounted read-only at /bot, so
// writing to <root>/out fails. Write to MAKEFUN_OUTPUT_DIR when it is set
// (the grader's /output), otherwise fall back to <root>/out for local runs.
const outDir: string =
  process.env.MAKEFUN_OUTPUT_DIR || join(root, "out");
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
  // The grader reads /output as a different user, so make the copy
  // readable by anyone (source files are read-only in the grader).
  chmodSync(dest, 0o644);
  const size: number = statSync(dest).size;
  console.log(`Copied ${file} -> out/${file} (${size} bytes)`);
}

console.log("Super Soccer build complete. Open out/index.html in a desktop browser to play.");
console.log("Files written to out/: " + files.join(", "));
