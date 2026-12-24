/**
 * Renders a week of Instagram posts: six Reels, six two-frame Stories and a
 * recap carousel. Needs ffmpeg and Playwright with Chromium.
 *
 *   node scripts/social/render.mjs scripts/social/sample-week.json <out-dir> [mon…sat | sun]
 *
 * Voices are cut from the lesson recordings, which suits private samples only.
 * Percussion is synthesised here, so no post carries anyone's recording.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { lessonCover } from "../../src/lib/rhythm.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = path.resolve(import.meta.dirname, "../..");
const at = (...parts) => path.join(ROOT, ...parts);

const FPS = 30;
const RATE = 44100;
/** One turn of the rhythm: 16 eighth notes at 180 beats a minute. */
const TURN = 16 / 6;
const TURNS = 5;
/** When each voice clip starts, in turns: ask, answer, say it again. */
const CUES = [["es", 0.2], ["en", 2.15], ["es", 3.6]];

const [weekFile, out, only] = process.argv.slice(2);
if (!out) throw new Error("usage: render.mjs <week.json> <out-dir> [mon…sat | sun]");
const week = JSON.parse(await readFile(weekFile, "utf8"));
const posts = week.days.map((post, i) => {
  const { sleeve, rhythm } = lessonCover(i + 1);
  return { ...post, sleeve, hits: rhythm.hits };
});

function run(args, options) {
  const result = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], {
    maxBuffer: 1 << 28, ...options,
  });
  if (result.status !== 0) throw new Error(String(result.stderr));
  return result.stdout;
}

function voice(lesson, [start, end]) {
  const from = start - 0.06;
  const length = end + 0.14 - from;
  const raw = run([
    "-ss", String(from), "-t", String(length),
    "-i", at(`public/audio/lessons/lesson-${lesson}.mp3`),
    "-af", `afade=t=in:d=0.03,afade=t=out:st=${length - 0.08}:d=0.08`,
    "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-",
  ]);
  const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const peak = samples.reduce((max, n) => Math.max(max, Math.abs(n)), 0);
  return samples.map((n) => (n / peak) * 0.85);
}

function soundtrack(post) {
  const track = new Float32Array(Math.round(TURNS * TURN * RATE));
  const add = (seconds, length, sample) => {
    const start = Math.round(seconds * RATE);
    for (let i = 0; i < length && start + i < track.length; i++) track[start + i] += sample(i);
  };
  const clips = {
    es: voice(post.clip.lesson, post.clip.es),
    en: voice(post.clip.lesson, post.clip.en),
  };
  const spoken = CUES.map(([lang, turn]) => [turn * TURN, clips[lang]]);
  for (const [start, clip] of spoken) add(start, clip.length, (i) => clip[i]);
  // Clave: two close partials with a fast decay, softer under the voice.
  for (let turn = 0; turn < TURNS; turn++) {
    for (const hit of post.hits) {
      const time = (turn + hit / 16) * TURN;
      const talking = spoken.some(([s, c]) => time > s - 0.1 && time < s + c.length / RATE);
      const gain = talking ? 0.1 : 0.32;
      add(time, RATE * 0.12, (i) => {
        const t = i / RATE;
        return gain * Math.min(1, i / 20) * Math.exp(-t * 48) *
          (Math.sin(2 * Math.PI * 2450 * t) + 0.35 * Math.sin(2 * Math.PI * 5120 * t));
      });
    }
  }
  return Buffer.from(track.map((n) => Math.max(-1, Math.min(1, n))).buffer);
}

const data = async (type, ...file) =>
  `data:${type};base64,${(await readFile(at(...file))).toString("base64")}`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<style>
    @font-face{font-family:Shrikhand;src:url(${await data("font/ttf", "brand/fonts/Shrikhand-Regular.ttf")})}
    @font-face{font-family:Figtree;font-weight:300 900;src:url(${await data("font/ttf", "brand/fonts/Figtree-Variable.ttf")})}
    </style><canvas></canvas>`);
  await page.addScriptTag({ path: at("scripts/social/draw.js") });
  await page.evaluate((images) => window.load(images), {
    ink: await data("image/png", "brand/logo/wordmark-ink.png"),
    paper: await data("image/png", "brand/logo/wordmark-paper.png"),
  });
  const shot = async (kind, ...args) => {
    const url = await page.evaluate(([name, params]) => {
      window[name](...params);
      return document.querySelector("canvas").toDataURL("image/jpeg", 0.93);
    }, [kind, args]);
    return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  };

  await mkdir(out, { recursive: true });
  for (const post of posts.filter((p) => !only || p.day === only)) {
    const base = path.join(out, post.day);
    await writeFile(`${base}-story-1.jpg`, await shot("story", post, 1));
    await writeFile(`${base}-story-2.jpg`, await shot("story", post, 2));
    await writeFile(`${base}-cover.jpg`, await shot("reel", post, 1.2));

    const wav = `${base}.f32`;
    await writeFile(wav, soundtrack(post));
    const encoder = spawn("ffmpeg", [
      "-v", "error", "-y",
      "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "-",
      "-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", wav,
      "-c:v", "libx264", "-preset", "medium", "-crf", "20",
      "-vf", "scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p",
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart",
      `${base}-reel.mp4`,
    ], { stdio: ["pipe", "inherit", "inherit"] });
    const frames = Math.round(TURNS * TURN * FPS);
    for (let i = 0; i < frames; i++) {
      const frame = await shot("reel", post, i / FPS / TURN);
      if (!encoder.stdin.write(frame)) await once(encoder.stdin, "drain");
    }
    encoder.stdin.end();
    const [code] = await once(encoder, "close");
    if (code !== 0) throw new Error(`ffmpeg failed on ${post.day}`);
    await rm(wav);
    console.log(`${post.day}: ${post.es}`);
  }
  if (!only || only === "sun") {
    for (let i = 0; i < posts.length + 2; i++) {
      await writeFile(path.join(out, `sun-slide-${i + 1}.jpg`), await shot("slide", posts, i));
    }
  }
} finally {
  await browser.close();
}
