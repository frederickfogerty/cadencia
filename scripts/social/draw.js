/**
 * Draws one frame of a post on a canvas. Runs in the browser page that
 * render.mjs opens. Look: DESIGN.md, "Beyond the app".
 */
const INK = "#0e2f26";
const PAPER = "#fff6f2";
const SLEEVES = {
  tomato: { bg: "#d62b17", text: PAPER, shape: "#ffb627", hit: "#ffd3cb" },
  mango: { bg: "#ffb627", text: INK, shape: "#d62b17", hit: INK },
  lagoon: { bg: "#35bfb0", text: INK, shape: "#ffd3cb", hit: INK },
  cane: { bg: "#a9d055", text: INK, shape: PAPER, hit: "#d62b17" },
  ink: { bg: INK, text: PAPER, shape: "#ffb627", hit: "#ffd3cb" },
};
const LEFT = 84;
const TAGLINE = "Understand salsa music";
/** When the answer appears, and how long each count lasts, in turns. */
const REVEAL = 2;
const COUNT = 0.5;

const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");
const marks = {};

const clamp = (n) => Math.max(0, Math.min(1, n));
const ease = (n) => 1 - (1 - clamp(n)) ** 3;
const mix = (a, b, t) => a + (b - a) * t;

window.load = async (images) => {
  await Promise.all([
    document.fonts.load("200px Shrikhand", "¡Azúcar!"),
    document.fonts.load("700 80px Figtree", "Sugar!"),
  ]);
  for (const [name, src] of Object.entries(images)) {
    marks[name] = new Image();
    marks[name].src = src;
    await marks[name].decode();
  }
};

/** Wordmark with the tagline under it. */
function wordmark(sleeve, y, height = 76) {
  const image = marks[sleeve.text === INK ? "ink" : "paper"];
  ctx.drawImage(image, LEFT, y, (image.width / image.height) * height, height);
  lines(TAGLINE, y + height + 50, { size: 42, weight: 600, width: 900, color: sleeve.text });
}

/** Largest Shrikhand size up to `max` at which the word fits the width. */
function poster(word, y, width, max, color) {
  ctx.font = "100px Shrikhand";
  const box = ctx.measureText(word);
  const wide = box.actualBoundingBoxLeft + box.actualBoundingBoxRight;
  const size = Math.min(max, (width / wide) * 100);
  ctx.font = `${size}px Shrikhand`;
  ctx.fillStyle = color;
  ctx.fillText(word, LEFT + (box.actualBoundingBoxLeft * size) / 100, y);
}

/** Wrapped Figtree text; returns the baseline after the last line. */
function lines(text, y, { size, weight = 700, width, color }) {
  ctx.font = `${weight} ${size}px Figtree`;
  ctx.fillStyle = color;
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      ctx.fillText(line, LEFT, y);
      y += size * 1.2;
      line = word;
    } else line = next;
  }
  ctx.fillText(line, LEFT, y);
  return y + size * 1.2;
}

/** The rhythm necklace. `pulse` (0-16) lights the bead being played. */
function rhythm(hits, sleeve, x, y, radius, pulse = null) {
  const at = (i) => {
    const angle = (i / 16) * Math.PI * 2 - Math.PI / 2;
    return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
  };
  ctx.fillStyle = sleeve.shape;
  ctx.beginPath();
  for (const hit of hits) ctx.lineTo(...at(hit));
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 16; i++) {
    const isHit = hits.includes(i);
    const since = pulse === null ? 99 : (pulse - i + 16) % 16;
    const swell = 1 + 0.55 * clamp(1 - since / 2.5);
    ctx.fillStyle = isHit ? sleeve.hit : sleeve.text;
    ctx.beginPath();
    ctx.arc(...at(i), radius * (isHit ? 0.085 : 0.028) * swell, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Counts down to the answer at the centre of the rhythm. The ring drains from
 * the first frame, so the wait is visible at once; 3, 2, 1 follow after the
 * word has been spoken, half a turn each.
 */
function countdown(sleeve, x, y, beat) {
  const color = sleeve.shape === SLEEVES.tomato.bg ? PAPER : INK;
  const ring = (from, to) => {
    ctx.beginPath();
    ctx.arc(x, y, 214, from * Math.PI * 2 - Math.PI / 2, to * Math.PI * 2 - Math.PI / 2);
    ctx.stroke();
  };
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = 26;
  ctx.globalAlpha = 0.2;
  ring(0, 1);
  ctx.globalAlpha = 1;
  if (beat < REVEAL) ring(beat / REVEAL, 1);
  const count = Math.ceil((REVEAL - beat) / COUNT);
  if (count >= 1 && count <= 3) {
    const since = (beat - (REVEAL - count * COUNT)) / COUNT;
    const pop = 1 + 0.35 * (1 - ease(since / 0.25));
    ctx.font = `${280 * pop}px Shrikhand`;
    ctx.fillStyle = color;
    const box = ctx.measureText(String(count));
    ctx.fillText(
      String(count),
      x + (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2,
      y + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2,
    );
  }
  ctx.restore();
}

/** Pill that sends people to the answer: tapping a Story moves it on. */
function tapPrompt(x, y) {
  const text = "Tap for the answer";
  ctx.font = "700 52px Figtree";
  const wide = ctx.measureText(text).width;
  const width = wide + 184;
  const left = x - width / 2;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.roundRect(left, y - 64, width, 128, 64);
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.fillText(text, left + 52, y + 18);
  const tip = left + width - 52;
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 9;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(tip - 48, y);
  ctx.lineTo(tip, y);
  ctx.moveTo(tip - 20, y - 20);
  ctx.lineTo(tip, y);
  ctx.lineTo(tip - 20, y + 20);
  ctx.stroke();
}

function size(width, height) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

/** Everything on the question and answer screens of a Reel or Story. */
function vertical(post, sleeve, { answer, pulse, note = null }) {
  ctx.fillStyle = sleeve.bg;
  ctx.fillRect(0, 0, 1080, 1920);
  const y = mix(1370, 1740, answer);
  rhythm(post.hits, sleeve, 720, y, 460, pulse);
  wordmark(sleeve, 250);
  if (answer < 1) {
    ctx.globalAlpha = 1 - answer;
    lines(post.hook, 490, { size: 56, width: 860, color: sleeve.text });
    ctx.globalAlpha = 1;
  }
  poster(post.es, mix(770, 670, answer), 912, 290, sleeve.text);
  if (answer > 0) {
    ctx.globalAlpha = clamp(answer * 2 - 1);
    const next = lines(post.en, 845, { size: 88, width: 912, color: sleeve.shape });
    lines(note ?? post.place, next + 4, {
      size: 50, weight: 600, width: 860, color: sleeve.text,
    });
    ctx.globalAlpha = 1;
  }
}

/** Reel frame at `beat`, counted in turns of the rhythm (2.67 s each). */
window.reel = (post, beat) => {
  size(1080, 1920);
  const pulse = (beat % 1) * 16;
  const sleeve = SLEEVES[post.sleeve];
  const flood = ease((beat - REVEAL) / 0.2);
  if (flood < 1) {
    vertical(post, sleeve, { answer: 0, pulse });
    countdown(sleeve, 720, 1370, beat);
  }
  if (flood > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(720, 1370, flood * 1700, 0, Math.PI * 2);
    ctx.clip();
    vertical(post, SLEEVES.ink, { answer: ease((beat - REVEAL) / 0.25), pulse });
    ctx.restore();
  }
};

/** Grid cover: the question without the countdown. */
window.cover = (post) => {
  size(1080, 1920);
  vertical(post, SLEEVES[post.sleeve], { answer: 0, pulse: null });
};

window.story = (post, frame) => {
  size(1080, 1920);
  if (frame === 1) {
    vertical({ ...post, hook: "Do you know this one?" }, SLEEVES[post.sleeve], {
      answer: 0, pulse: null,
    });
    tapPrompt(700, 1370);
  } else vertical(post, SLEEVES.ink, { answer: 1, pulse: null });
};

/** Sunday carousel: each slide answers the last word and asks the next. */
window.slide = (posts, index) => {
  size(1080, 1350);
  const last = posts[index - 2];
  const next = posts[index - 1];
  const sleeve = SLEEVES[next?.sleeve ?? (index === 0 ? "tomato" : "ink")];
  ctx.fillStyle = sleeve.bg;
  ctx.fillRect(0, 0, 1080, 1350);
  if (index === 0) {
    rhythm(posts[0].hits, sleeve, 760, 1130, 430);
    wordmark(sleeve, 84);
    ctx.font = "168px Shrikhand";
    ctx.fillStyle = sleeve.text;
    ctx.fillText("Six salsa", LEFT, 400);
    ctx.fillText("words", LEFT, 570);
    lines("How many do you know?", 668, { size: 56, width: 900, color: sleeve.text });
    return;
  }
  const split = last ? 480 : 0;
  if (next) rhythm(next.hits, sleeve, 780, last ? 1330 : 1130, last ? 300 : 430);
  if (last) {
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, 1080, split);
    poster(last.es, 190, 620, 110, PAPER);
    const y = lines(last.en, 290, { size: 64, width: 912, color: "#ffb627" });
    lines(last.place, y, { size: 38, weight: 600, width: 900, color: PAPER });
  }
  if (next) {
    if (!last) wordmark(sleeve, 84);
    lines(next.hook, split + (last ? 120 : 310), { size: 50, width: 912, color: sleeve.text });
    poster(next.es, split + (last ? 370 : 600), 912, 260, sleeve.text);
  } else {
    rhythm(posts[0].hits, sleeve, 800, 1240, 340);
    lines("How many did you get?", 640, { size: 80, width: 912, color: PAPER });
    lines("Hear them all in the app. Link in bio.", 750, {
      size: 48, weight: 600, width: 860, color: PAPER,
    });
  }
};
