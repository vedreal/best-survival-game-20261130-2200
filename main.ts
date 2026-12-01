/**
 * main.ts — build script for the Emberfall Vale make.fun entry.
 *
 * Run from the repo root with Node 22+:
 *   node main.ts
 *
 * It copies game/ and screenshots/ into /output and writes
 * /output/dossier.json using buildDossier from vendor/makefun-game.ts.
 * Output goes to /output (absolute) so the grader finds it in place.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

// The grader runs `node /bot/main.ts` with its working directory set to /,
// never /bot, so the repo root must come from this file's own location,
// not from process.cwd(). Outside the grader, MAKEFUN_OUTPUT_DIR stands
// in for /output.
const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const GAME_DIR = join(ROOT, "game");
const SHOTS_DIR = join(ROOT, "screenshots");

// Determinism: the grader runs this program twice and demands byte-identical
// /output. vendor/makefun-game.ts defaults builtAt to the wall-clock time
// when it is omitted, so every run used to stamp a different timestamp into
// dossier.json and the entry failed run_deterministic. Pin the build stamp
// to the competition's opening instant, a fixed constant, so the dossier
// is identical on every run.
const FIXED_BUILT_AT = "2026-11-30T22:00:00.000Z";

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function listFiles(dir: string, base: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const rel = base ? base + "/" + name : name;
    if (statSync(full).isDirectory()) out.push(...listFiles(full, rel));
    else out.push(rel);
  }
  return out;
}

/** Minimal PNG dimension reader (IHDR chunk). Throws on non-PNG data. */
function pngSize(buf: Buffer): { width: number; height: number } {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error("not a PNG file");
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const SHOT_LABELS: Record<string, string> = {
  "01-day.jpg": "Day — gathering wood by the campfire",
  "02-dusk.jpg": "Dusk — walls and a lit campfire before night",
  "03-night.jpg": "Night — wolves at the edge of the firelight",
  "04-gameover.jpg": "Game over — the vale claims another survivor",
};

/** Competition limits for screenshots (enforced at build time). */
const MAX_SHOT_BYTES = 256 * 1024;
const MAX_SHOT_LONG_SIDE = 1280;
const MIN_SHOT_SHORT_SIDE = 480;

function validateScreenshot(name: string, width: number, height: number, bytes: number): void {
  if (bytes > MAX_SHOT_BYTES) {
    throw new Error(`screenshot ${name} is ${bytes} bytes, over the ${MAX_SHOT_BYTES} byte limit`);
  }
  const longSide = Math.max(width, height);
  const shortSide = Math.min(width, height);
  if (longSide > MAX_SHOT_LONG_SIDE) {
    throw new Error(`screenshot ${name} long side is ${longSide}px, over the ${MAX_SHOT_LONG_SIDE}px limit`);
  }
  if (shortSide < MIN_SHOT_SHORT_SIDE) {
    throw new Error(`screenshot ${name} short side is ${shortSide}px, under the ${MIN_SHOT_SHORT_SIDE}px minimum`);
  }
}

function main(): void {
  if (!existsSync(GAME_DIR)) throw new Error("missing game/ directory");
  if (!existsSync(SHOTS_DIR)) throw new Error("missing screenshots/ directory");

  mkdirSync(OUT, { recursive: true });
  // The grader hands the program a fresh /output, but if this ever runs
  // twice against the same one, the first run's copies are read-only
  // (mode 0444, copied from the read-only repo), so overwriting them
  // would fail with EACCES. Clear only the entries inside the target
  // directories — never /output itself, which the program may not
  // remove, rename or chmod — then copy fresh.
  for (const target of [join(OUT, "game"), join(OUT, "screenshots")]) {
    if (existsSync(target)) {
      for (const name of readdirSync(target)) {
        rmSync(join(target, name), { recursive: true, force: true });
      }
    }
  }
  cpSync(GAME_DIR, join(OUT, "game"), { recursive: true });
  cpSync(SHOTS_DIR, join(OUT, "screenshots"), { recursive: true });

  const files = listFiles(GAME_DIR, "game").map((rel) => {
    const buf = readFileSync(join(ROOT, rel.split("/").join(sep)));
    return { path: rel, bytes: buf.length, sha256: sha256(buf) };
  });

  const screenshots = readdirSync(SHOTS_DIR)
    .filter((n) => /\.(png|jpe?g)$/i.test(n))
    .sort()
    .map((name) => {
      const buf = readFileSync(join(SHOTS_DIR, name));
      let width = 0;
      let height = 0;
      if (/\.png$/i.test(name)) {
        const size = pngSize(buf);
        width = size.width;
        height = size.height;
      } else {
        // JPEG: walk markers for the SOF segment that carries dimensions.
        let off = 2;
        while (off + 9 < buf.length) {
          if (buf[off] !== 0xff) break;
          const marker = buf[off + 1];
          const len = buf.readUInt16BE(off + 2);
          if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            height = buf.readUInt16BE(off + 5);
            width = buf.readUInt16BE(off + 7);
            break;
          }
          off += 2 + len;
        }
      }
      return {
        file: name,
        width,
        height,
        bytes: buf.length,
        label: SHOT_LABELS[name] ?? name,
        cover: false,
      };
    })
    .map((shot) => {
      validateScreenshot(shot.file, shot.width, shot.height, shot.bytes);
      return shot;
    });

  if (screenshots.length < 3 || screenshots.length > 4) {
    throw new Error(`expected 3 or 4 screenshots, found ${screenshots.length}`);
  }

  const dossier = buildDossier({
    // builtAt is pinned to a fixed constant (see FIXED_BUILT_AT above):
    // never let the wall clock leak into the output, or the two grader
    // runs will differ and the entry fails run_deterministic again.
    builtAt: FIXED_BUILT_AT,
    game: {
      title: "Emberfall Vale",
      slug: "best-survival-game-20261130-2200",
      description:
        "An original top-down 2D survival game. Gather wood, stone, berries and fiber by day, build a campfire, torch, walls and bandages, and hold the firelight against the wolves that hunt each night. Survive 5 days to win.",
      controls: [
        "WASD / arrows — move",
        "Mouse — aim, click or Space — swing axe",
        "E — eat a berry (+25 food, +5 health)",
        "1 campfire · 2 torch · 3 sturdy axe · 4 wall · 5 bandage",
        "F — feed the campfire with wood",
        "B — use a bandage (+30 health)",
        "P — pause · M — mute",
      ],
      features: [
        "Day and night cycle with dusk and dawn",
        "Health and hunger readouts with starvation and regeneration",
        "Inventory: wood, stone, berries, fiber, bandages",
        "Gathering: chop trees, rocks, berry bushes and fiber plants",
        "Building: campfire, torch, sturdy axe, walls, bandages",
        "Night threat: wolves that hunt the player and chew walls",
        "Campfire light repels wolves; torch light slows them",
        "WebAudio sound effects, synthesized in code",
      ],
      winCondition: "Survive 5 full days and nights in Emberfall Vale.",
    },
    files,
    screenshots,
  });

  const dossierPath = join(OUT, "dossier.json");
  // A stale dossier.json from an earlier run in the same /output would
  // be read-only; remove it first so the fresh write cannot EACCES.
  if (existsSync(dossierPath)) rmSync(dossierPath, { force: true });
  writeFileSync(dossierPath, JSON.stringify(dossier, null, 2) + "\n", "utf8");
  console.log(`wrote ${dossierPath} (${files.length} game files, ${screenshots.length} screenshots)`);
}

main();
