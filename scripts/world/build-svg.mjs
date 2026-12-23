// Builds public/world.svg from src/lib/world-paths.json: one shape per country, which every still map points at (<use>),
// so no page carries the world itself. Prints the version to put in src/lib/geo.ts when the shapes change.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const world = JSON.parse(readFileSync(new URL("../../src/lib/world-paths.json", import.meta.url), "utf8"));
const shapes = Object.entries(world).map(([iso, c]) => `<path id="${iso}" d="${c[0]}"/>`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><g id="land">${shapes}</g></svg>`;
writeFileSync(new URL("../../public/world.svg", import.meta.url), svg);
console.log(createHash("sha256").update(svg).digest("hex").slice(0, 8));
