import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { INDEX_FILE, type PlaceIndex } from "../../src/lib/place-files.ts";
import { oneOfEach, toFiles, wanted, type Pulled } from "./build.mts";
import { CITIES } from "./cities.mts";
import { bucket, putPlaces } from "./bucket.mts";

// node scripts/places/cli.mts boxes | build rows.jsonl <folder> | put <folder>. See README.md.
const [what, from, to] = process.argv.slice(2);

if (what === "boxes") {
  console.log(JSON.stringify(CITIES.map((c) => {
    const up = c.km / 111.2, side = up / Math.cos((c.lat * Math.PI) / 180);
    return [c.lng - side, c.lat - up, c.lng + side, c.lat + up];
  })));
} else if (what === "build" && from && to) {
  let release = "", read = 0;
  const rows: Pulled[] = [];
  for await (const line of createInterface({ input: createReadStream(from) })) {
    const r = JSON.parse(line) as Pulled & { release?: string };
    if (r.release) { release = r.release; continue; }
    read++;
    if (wanted(r)) rows.push(r);
  }
  const once = oneOfEach(rows, CITIES), { index, files } = toFiles(release, once, CITIES), sizes = Object.values(index.files).sort((a, b) => b - a);
  for (const [path, body] of files) {
    await mkdir(dirname(join(to, path)), { recursive: true });
    await writeFile(join(to, path), body);
  }
  console.log(`${release}: ${read} places read, ${rows.length} to visit, ${once.length} without doubles`);
  console.log(`${sizes.length} files, ${(sizes.reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB, the largest ${Math.round(sizes[0] / 1e3)} KB`);
  for (const c of CITIES) console.log(`${c.name.padEnd(16)}${once.filter((p) => Math.abs(p.lat - c.lat) < c.km / 111.2 && Math.abs(p.lng - c.lng) < c.km / 111.2 / Math.cos((c.lat * Math.PI) / 180)).length}`);
} else if (what === "put" && from) {
  const index = JSON.parse(await readFile(join(from, INDEX_FILE), "utf8")) as PlaceIndex;
  console.log(await putPlaces(bucket(), index, (path) => readFile(join(from, path))));
} else {
  console.error("Usage: cli.mts boxes | build <rows.jsonl> <folder> | put <folder>");
  process.exit(1);
}
