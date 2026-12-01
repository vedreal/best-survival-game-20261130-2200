/**
 * makefun-game.ts — tiny dossier builder for make.fun game entries.
 *
 * Written fresh for Emberfall Vale. It takes a plain description of the
 * built game (metadata, file inventory, screenshots) and returns the
 * dossier object that main.ts writes to /output/dossier.json.
 * No imports, no I/O, no side effects: pure data shaping so the
 * dossier format stays identical no matter which game uses it.
 */

export interface DossierFile {
  /** path inside the entry, always slash-separated, e.g. "game/index.html" */
  path: string;
  /** file size in bytes */
  bytes: number;
  /** lowercase hex sha256 of the file bytes */
  sha256: string;
}

export interface DossierScreenshot {
  /** file name inside screenshots/, e.g. "01-day.png" */
  file: string;
  /** pixel width of the image */
  width: number;
  /** pixel height of the image */
  height: number;
  /** file size in bytes */
  bytes: number;
  /** short human label, e.g. "Day — gathering wood" */
  label: string;
  /** true for the cover image (first screenshot by name) */
  cover: boolean;
}

export interface DossierGame {
  title: string;
  slug: string;
  description: string;
  /** how to play, one line per control */
  controls: string[];
  /** the systems a judge can see in the screenshots */
  features: string[];
  /** the win condition, in one sentence */
  winCondition: string;
}

export interface DossierOptions {
  game: DossierGame;
  files: DossierFile[];
  screenshots: DossierScreenshot[];
  /** ISO-8601 build timestamp; defaults to now when omitted */
  builtAt?: string;
}

export interface GameDossier {
  format: "makefun-game-dossier";
  version: 1;
  builtAt: string;
  game: DossierGame;
  files: DossierFile[];
  screenshots: DossierScreenshot[];
  counts: { files: number; screenshots: number; totalBytes: number };
}

/** Sort files by path and screenshots by file name, then assemble the dossier. */
export function buildDossier(options: DossierOptions): GameDossier {
  const files = [...options.files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const screenshots = [...options.screenshots]
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .map((s, i) => ({ ...s, cover: i === 0 }));
  const totalBytes =
    files.reduce((sum, f) => sum + f.bytes, 0) +
    screenshots.reduce((sum, s) => sum + s.bytes, 0);
  return {
    format: "makefun-game-dossier",
    version: 1,
    builtAt: options.builtAt ?? new Date().toISOString(),
    game: options.game,
    files,
    screenshots,
    counts: { files: files.length, screenshots: screenshots.length, totalBytes },
  };
}
