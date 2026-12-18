import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

// One-frame gag: the gibberish glowing on the monitor behind the cat.
const opener = "ASDFGHJKL;;;;";
const WIDTH = 1024;
const HEIGHT = 1024;

type RGB = [number, number, number];

function validateCanvas(width: number, height: number, bytes: number): void {
  if (width !== 1024 || height !== 1024) {
    throw new Error(`entry must be 1024x1024, got ${width}x${height}`);
  }
  if (bytes < 1 || bytes > 1024 * 1024) {
    throw new Error(`entry PNG must be at most 1 MiB, got ${bytes} bytes`);
  }
  if (!opener.includes("ASDF")) {
    throw new Error("the screen must show keyboard gibberish");
  }
}

const punch = "SENT TO BOSS";

// ---- tiny raster canvas (pure Node, no image libraries) ----
const px = new Uint8Array(WIDTH * HEIGHT * 3);

function setPx(x: number, y: number, c: RGB): void {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= WIDTH || yi >= HEIGHT) return;
  const i = (yi * WIDTH + xi) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}

function rect(x: number, y: number, w: number, h: number, c: RGB): void {
  for (let j = Math.round(y); j < Math.round(y + h); j++)
    for (let i = Math.round(x); i < Math.round(x + w); i++) setPx(i, j, c);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) setPx(x, y, c);
    }
}

function polygon(points: Array<[number, number]>, c: RGB): void {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++)
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
          inside = !inside;
      }
      if (inside) setPx(x, y, c);
    }
}

function thickLine(
  x1: number, y1: number, x2: number, y2: number, w: number, c: RGB,
): void {
  const minX = Math.floor(Math.min(x1, x2) - w);
  const maxX = Math.ceil(Math.max(x1, x2) + w);
  const minY = Math.floor(Math.min(y1, y2) - w);
  const maxY = Math.ceil(Math.max(y1, y2) + w);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
      const ex = x1 + t * dx - x;
      const ey = y1 + t * dy - y;
      if (ex * ex + ey * ey <= (w / 2) * (w / 2)) setPx(x, y, c);
    }
}

// ---- 5x7 bitmap font, drawn by hand for the screen text ----
const FONT: Record<string, string[]> = {
  A: ["01110","10001","10001","11111","10001","10001","10001"],
  B: ["11110","10001","10001","11110","10001","10001","11110"],
  C: ["01110","10001","10000","10000","10000","10001","01110"],
  D: ["11100","10010","10001","10001","10001","10010","11100"],
  E: ["11111","10000","10000","11110","10000","10000","11111"],
  F: ["11111","10000","10000","11110","10000","10000","10000"],
  G: ["01110","10001","10000","10111","10001","10001","01111"],
  H: ["10001","10001","10001","11111","10001","10001","10001"],
  I: ["01110","00100","00100","00100","00100","00100","01110"],
  J: ["00111","00010","00010","00010","00010","10010","01100"],
  K: ["10001","10010","10100","11000","10100","10010","10001"],
  L: ["10000","10000","10000","10000","10000","10000","11111"],
  M: ["10001","11011","10101","10101","10001","10001","10001"],
  N: ["10001","11001","10101","10011","10001","10001","10001"],
  O: ["01110","10001","10001","10001","10001","10001","01110"],
  P: ["11110","10001","10001","11110","10000","10000","10000"],
  Q: ["01110","10001","10001","10001","10101","10010","01101"],
  R: ["11110","10001","10001","11110","10100","10010","10001"],
  S: ["01111","10000","10000","01110","00001","00001","11110"],
  T: ["11111","00100","00100","00100","00100","00100","00100"],
  U: ["10001","10001","10001","10001","10001","10001","01110"],
  V: ["10001","10001","10001","10001","10001","01010","00100"],
  W: ["10001","10001","10001","10101","10101","11011","10001"],
  X: ["10001","01010","00100","00100","00100","01010","10001"],
  Y: ["10001","10001","01010","00100","00100","00100","00100"],
  Z: ["11111","00001","00010","00100","01000","10000","11111"],
  ";": ["00000","00100","00100","00000","00100","00100","01000"],
  ":": ["00000","00100","00100","00000","00100","00100","00000"],
  "!": ["00100","00100","00100","00100","00100","00000","00100"],
  "?": ["01110","10001","00001","00010","00100","00000","00100"],
  " ": ["00000","00000","00000","00000","00000","00000","00000"],
};

function drawText(text: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const glyph = FONT[ch] || FONT[" "];
    for (let row = 0; row < 7; row++)
      for (let col = 0; col < 5; col++)
        if (glyph[row][col] === "1")
          rect(cx + col * scale, y + row * scale, scale, scale, c);
    cx += 6 * scale;
  }
}

function drawScene(): void {
  const ink: RGB = [38, 32, 54];
  const orange: RGB = [245, 146, 44];
  const orangeDark: RGB = [214, 105, 24];
  const cream: RGB = [255, 238, 205];
  const pink: RGB = [244, 114, 140];

  // Wall: deep-night gradient with a soft monitor glow.
  for (let y = 0; y < HEIGHT; y++) {
    const t = y / HEIGHT;
    rect(0, y, WIDTH, 1, [Math.round(24 + 30 * t), Math.round(28 + 22 * t), Math.round(62 + 30 * t)]);
  }
  ellipse(720, 270, 380, 300, [52, 74, 118]);
  ellipse(720, 270, 300, 235, [66, 96, 140]);

  // Monitor with the glowing gibberish.
  rect(478, 58, 500, 420, ink);
  rect(498, 78, 460, 360, [196, 240, 244]);
  rect(498, 78, 460, 52, [120, 200, 220]);
  ellipse(528, 104, 13, 13, [240, 90, 90]);
  ellipse(566, 104, 13, 13, [250, 200, 70]);
  ellipse(604, 104, 13, 13, [90, 205, 130]);
  drawText("TO: BOSS", 640, 90, 4, [30, 70, 96]);
  drawText(opener, 640, 176, 4, [28, 52, 110]);
  drawText("QWERTYUIOP!!!", 640, 236, 4, [28, 52, 110]);
  drawText("ZXCVBNM????", 640, 296, 4, [28, 52, 110]);
  rect(690, 478, 90, 60, ink);
  rect(610, 532, 250, 22, ink);

  // Tail curling out behind the body, striped.
  thickLine(610, 830, 800, 760, 64, orangeDark);
  thickLine(800, 760, 850, 640, 58, orange);
  thickLine(838, 690, 862, 672, 60, orangeDark);
  thickLine(852, 628, 876, 618, 52, cream);

  // Keyboard the cat is sitting on: a wide slab of chunky keys.
  polygon([[70, 1024], [954, 1024], [886, 748], [138, 748]], [44, 40, 72]);
  polygon([[92, 1006], [932, 1006], [872, 766], [152, 766]], [70, 64, 104]);
  const keyRows: Array<[number, number, number, number]> = [
    [788, 190, 74, 11], [852, 168, 80, 11], [918, 146, 86, 11], [982, 128, 92, 10],
  ];
  for (const [ky, kx, kw, count] of keyRows)
    for (let i = 0; i < count; i++) {
      const x = kx + i * (kw + 8);
      const lit = ky === 852 && x > 600 && x < 800;
      rect(x, ky, kw, 46, lit ? [255, 205, 64] : [214, 218, 236]);
      rect(x, ky, kw, 10, lit ? [255, 228, 130] : [240, 242, 252]);
    }

  // Body planted squarely on the keys.
  ellipse(405, 790, 272, 205, ink);
  ellipse(405, 782, 258, 192, orange);
  ellipse(405, 828, 150, 128, cream);
  for (const sx of [230, 285, 525, 580])
    thickLine(sx, 690, sx - 18, 770, 20, orangeDark);

  // One paw raised in denial, toe beans to the viewer.
  thickLine(235, 720, 128, 560, 92, ink);
  thickLine(235, 720, 128, 560, 76, orange);
  ellipse(118, 528, 78, 88, ink);
  ellipse(118, 528, 66, 76, orange);
  ellipse(118, 556, 34, 28, pink);
  for (const [tx, ty] of [[72, 492], [108, 472], [146, 478], [168, 508]] as Array<[number, number]>)
    ellipse(tx, ty, 17, 22, pink);
  // Denial motion arcs by the raised paw.
  thickLine(36, 430, 66, 402, 12, cream);
  thickLine(196, 404, 226, 376, 12, cream);

  // The other paw, still planted on the glowing keys.
  thickLine(560, 740, 700, 842, 96, ink);
  thickLine(560, 740, 700, 842, 80, orange);
  ellipse(722, 864, 92, 62, ink);
  ellipse(722, 858, 80, 52, orange);
  for (const tx of [668, 706, 744, 778])
    thickLine(tx, 826, tx, 862, 9, orangeDark);

  // Ears, then the big innocent head.
  polygon([[168, 330], [196, 118], [356, 232]], ink);
  polygon([[186, 310], [208, 152], [332, 234]], orange);
  polygon([[214, 282], [226, 196], [300, 240]], pink);
  polygon([[642, 330], [614, 118], [454, 232]], ink);
  polygon([[624, 310], [602, 152], [478, 234]], orange);
  polygon([[596, 282], [584, 196], [510, 240]], pink);
  ellipse(405, 442, 282, 248, ink);
  ellipse(405, 436, 268, 234, orange);
  // Forehead stripes.
  for (const sx of [330, 405, 480])
    thickLine(sx, 226, sx, 292, 22, orangeDark);
  thickLine(176, 430, 238, 446, 18, orangeDark);
  thickLine(634, 430, 572, 446, 18, orangeDark);

  // Huge wide eyes, pupils slid sideways: caught, denying everything.
  ellipse(300, 428, 78, 92, ink);
  ellipse(300, 428, 68, 82, [255, 255, 255]);
  ellipse(510, 428, 78, 92, ink);
  ellipse(510, 428, 68, 82, [255, 255, 255]);
  ellipse(332, 404, 34, 46, ink);
  ellipse(542, 404, 34, 46, ink);
  ellipse(344, 386, 13, 17, [255, 255, 255]);
  ellipse(554, 386, 13, 17, [255, 255, 255]);
  // Raised innocent brows.
  thickLine(238, 318, 330, 292, 16, ink);
  thickLine(572, 318, 480, 292, 16, ink);

  // Muzzle, tiny nose, small round "who, me?" mouth.
  ellipse(405, 572, 128, 82, cream);
  polygon([[372, 532], [438, 532], [405, 566]], pink);
  ellipse(405, 606, 26, 32, ink);
  ellipse(405, 606, 17, 23, [120, 52, 64]);
  ellipse(238, 556, 44, 26, [250, 170, 150]);
  ellipse(572, 556, 44, 26, [250, 170, 150]);
  // Whiskers.
  for (const [y1, y2] of [[540, 516], [566, 566], [592, 616]] as Array<[number, number]>) {
    thickLine(300, y1, 128, y2, 8, cream);
    thickLine(510, y1, 682, y2, 8, cream);
  }
  // One guilty sweat drop.
  ellipse(676, 330, 24, 34, [140, 220, 250]);
  polygon([[652, 322], [700, 322], [676, 272]], [140, 220, 250]);
  ellipse(668, 322, 8, 13, [225, 248, 255]);

  // The twist, stamped in red over the screen's lower corner.
  rect(646, 372, 306, 58, [224, 48, 58]);
  drawText(punch, 656, 387, 4, [255, 246, 235]);
}

// ---- minimal PNG encoder (RGB, filter 0) ----
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(): Buffer {
  const raw = Buffer.alloc(HEIGHT * (1 + WIDTH * 3));
  for (let y = 0; y < HEIGHT; y++) {
    raw[y * (1 + WIDTH * 3)] = 0;
    Buffer.from(px.buffer, y * WIDTH * 3, WIDTH * 3).copy(
      raw, y * (1 + WIDTH * 3) + 1,
    );
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(WIDTH, 0);
  ihdr.writeUInt32BE(HEIGHT, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function main(): void {
  if (!punch.includes("BOSS")) throw new Error("the twist must be on screen");
  drawScene();
  const png = encodePng();
  validateCanvas(WIDTH, HEIGHT, png.length);
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "entry.png"), png);
}

main();
