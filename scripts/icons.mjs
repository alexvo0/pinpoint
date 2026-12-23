// Draws the app icons from the logo: node scripts/icons.mjs (needs Playwright's Chromium). Run again when the logo changes.
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";

const { chromium } = createRequire(import.meta.url)("playwright");
const LOGO = "M53 105A95 95 0 1 1 122 196.500Q119.500 196 119.500 193V148Q119.500 144.500 123 146.500A49 49 0 1 0 100 105V267Q100 271 96 269.500C76 262 54 246 54 230Z";

/** size: pixels. logo: height of the logo as a share of the icon. round: corner, as a share, for the tab of a browser. */
const svg = (logo, round = 0) => {
  const k = (512 * logo) / 270, x = 256 - 148 * k, y = 256 - 141 * k;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#4A35E8"/><stop offset=".5" stop-color="#7A55F7"/><stop offset="1" stop-color="#E070C8"/></linearGradient></defs><rect width="512" height="512" rx="${512 * round}" fill="url(#g)"/><path transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(4)})" d="${LOGO}" fill="#fff"/></svg>\n`;
};

const browser = await chromium.launch();
const png = async (size, source) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${source}`);
  const shot = await page.screenshot({ omitBackground: true });
  await page.close();
  return shot;
};
/** An .ico is a small table with PNGs behind it. */
const ico = (pics) => {
  const head = Buffer.alloc(6 + 16 * pics.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pics.length, 4);
  let at = head.length;
  pics.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size, o);
    head.writeUInt8(size, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += data.length;
  });
  return Buffer.concat([head, ...pics.map((p) => p.data)]);
};

const tab = svg(0.72, 0.24), full = svg(0.6);
await writeFile("src/app/icon.svg", tab);
await writeFile("src/app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(size, tab) })))));
await writeFile("src/app/apple-icon.png", await png(180, full));
await writeFile("public/icons/192.png", await png(192, svg(0.6, 0.22)));
await writeFile("public/icons/512.png", await png(512, svg(0.6, 0.22)));
// Android cuts this one to its own shape: the logo stays inside the middle 80%.
await writeFile("public/icons/cut.png", await png(512, svg(0.5)));
await browser.close();
