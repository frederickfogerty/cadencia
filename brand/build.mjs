/**
 * Renders the logo files, app icons and splash screens from one definition.
 * Run with `npm run brand` after changing the mark or its colours, and commit
 * the results. src/components/brand/logo.tsx carries the same geometry.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import opentype from "opentype.js";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const at = (...parts) => path.join(ROOT, ...parts);

const TOMATO = "#d62b17";
const GUAVA = "#ffd3cb";
const PAPER = "#fff6f2";
const INK = "#0e2f26";

/* ---- The mark: 3-2 son clave on a 16-pulse circle, turned two pulses so the
        widest rest faces right and the arc between the end hits is a C. ---- */
const RADIUS = 30;
const BEAD = 10.5;
const STROKE = 7;
const EXTENT = RADIUS + BEAD;
const SON_CLAVE = [0, 3, 6, 10, 12];
const TURN = 6;

const beads = SON_CLAVE.map((hit) => {
  const angle = ((hit + TURN) / 16) * Math.PI * 2 - Math.PI / 2;
  return [Math.cos(angle) * RADIUS, Math.sin(angle) * RADIUS].map(
    (n) => Math.round(n * 100) / 100 + 0,
  );
});
const [arcEnd, arcStart] = [beads[0], beads.at(-1)];

const mark = (color) =>
  `<path d="M ${arcStart.join(" ")} A ${RADIUS} ${RADIUS} 0 1 0 ${arcEnd.join(" ")}" fill="none" stroke="${color}" stroke-width="${STROKE}" stroke-linecap="round"/>` +
  beads
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${BEAD}" fill="${color}"/>`)
    .join("");

/** The C is open on the right, so its centre sits left of the circle's. */
const SHIFT = (EXTENT - (arcStart[0] + BEAD)) / 2;

/** Square tile with the mark filling `scale` of its width. */
const tile = (background, color, scale, corner = 0) => {
  const half = EXTENT / scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-half} ${-half} ${half * 2} ${half * 2}">${
    background
      ? `<rect x="${-half}" y="${-half}" width="${half * 2}" height="${half * 2}" rx="${half * 2 * corner}" fill="${background}"/>`
      : ""
  }<g transform="translate(${SHIFT.toFixed(2)} 0)">${mark(color)}</g></svg>\n`;
};

/** Mark plus outlined name, so the file needs no installed font. */
async function wordmark(color) {
  const file = await readFile(at("brand/fonts/Shrikhand-Regular.ttf"));
  const font = opentype.parse(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
  );
  const name = font.getPath("Cadencia", EXTENT + 8, 23, 68, {
    letterSpacing: 0.025,
  });
  const box = name.getBoundingBox();
  const width = box.x2 + EXTENT + 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-EXTENT} ${-EXTENT} ${width.toFixed(1)} ${EXTENT * 2}">${mark(color)}<path d="${name.toPathData(2)}" fill="${color}"/></svg>\n`;
}

/** Opaque RGB: the App Store rejects icons that carry an alpha channel. */
async function png(svg, size, file, { opaque = true } = {}) {
  let image = sharp(Buffer.from(svg), { density: 600 }).resize(size, size);
  if (opaque) image = image.flatten({ background: TOMATO }).removeAlpha();
  await image.png({ compressionLevel: 9 }).toFile(file);
}

await mkdir(at("brand/logo"), { recursive: true });
for (const [name, color] of Object.entries({
  ink: INK,
  paper: PAPER,
  tomato: TOMATO,
})) {
  await writeFile(at(`brand/logo/mark-${name}.svg`), tile(null, color, 1));
  const lockup = await wordmark(color);
  await writeFile(at(`brand/logo/wordmark-${name}.svg`), lockup);
  await png(tile(null, color, 1), 1024, at(`brand/logo/mark-${name}.png`), {
    opaque: false,
  });
  await sharp(Buffer.from(lockup), { density: 600 })
    .resize({ width: 2000 })
    .png({ compressionLevel: 9 })
    .toFile(at(`brand/logo/wordmark-${name}.png`));
}

// Web icons. Maskable ones keep the mark inside the 80% safe circle.
await writeFile(at("public/icons/icon.svg"), tile(TOMATO, PAPER, 0.7, 0.22));
const rounded = tile(TOMATO, PAPER, 0.68, 0.22);
await png(rounded, 192, at("public/icons/icon-192.png"), { opaque: false });
await png(rounded, 512, at("public/icons/icon-512.png"), { opaque: false });
const square = tile(TOMATO, PAPER, 0.6);
await png(square, 180, at("public/icons/apple-touch-icon.png"));
await png(square, 192, at("public/icons/icon-maskable-192.png"));
await png(square, 512, at("public/icons/icon-maskable-512.png"));

// iOS shell.
const assets = "ios/App/App/Assets.xcassets";
await png(square, 1024, at(assets, "AppIcon.appiconset/AppIcon-512@2x.png"));
const splash = at(assets, "Splash.imageset/splash-2732x2732.png");
await png(tile(GUAVA, INK, 0.16), 2732, splash);
for (const n of [1, 2]) {
  await copyFile(splash, at(assets, `Splash.imageset/splash-2732x2732-${n}.png`));
}

// Android shell. Launchers crop the adaptive foreground, and the splash icon,
// to a circle, so the mark stays well inside it.
const res = "android/app/src/main/res";
for (const [density, scale] of Object.entries({
  mdpi: 1,
  hdpi: 1.5,
  xhdpi: 2,
  xxhdpi: 3,
  xxxhdpi: 4,
})) {
  const mipmap = (name) => at(res, `mipmap-${density}`, `${name}.png`);
  const clear = { opaque: false };
  await mkdir(at(res, `drawable-${density}`), { recursive: true });
  await png(tile(null, PAPER, 0.44), 108 * scale, mipmap("ic_launcher_foreground"), clear);
  await png(rounded, 48 * scale, mipmap("ic_launcher"), clear);
  await png(tile(TOMATO, PAPER, 0.6, 0.5), 48 * scale, mipmap("ic_launcher_round"), clear);
  await png(tile(null, INK, 0.44), 288 * scale, mipmap("ic_splash"), clear);
  const status = at(res, `drawable-${density}`, "ic_stat_cadencia.png");
  await png(tile(null, "#ffffff", 0.9), 24 * scale, status, clear);
}
