"""Reads the places in our cities from Overture Maps (https://docs.overturemaps.org/guides/places/).

    pip install pyarrow
    node scripts/places/cli.mts boxes > boxes.json
    python scripts/places/pull.py boxes.json rows.jsonl [release]

Reads the public bucket without an account; without a release the newest one. Writes one place per line, uncleaned:
`cli.mts build` does that. Only the parts of the files that touch a box are read, which takes a few minutes.
"""

import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq

BUCKET = "overturemaps-us-west-2/release"
COLUMNS = ["id", "names.primary", "taxonomy.primary", "taxonomy.hierarchy", "confidence", "operating_status", "addresses", "bbox"]
CORNERS = ["bbox.xmin", "bbox.xmax", "bbox.ymin", "bbox.ymax"]
# Lower is mostly a company somebody registered at home.
SURE = 0.7
S3 = fs.S3FileSystem(anonymous=True, region="us-west-2", request_timeout=60, proxy_options=os.environ.get("HTTPS_PROXY"))


def again(read):
    for attempt in range(4):
        try:
            return read()
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2)


def groups(path, boxes):
    """The row groups of a file that touch a box, by the smallest and largest corner each says it has. Some at a time."""
    file = again(lambda: pq.ParquetFile(S3.open_input_file(path), pre_buffer=True))
    at = {file.schema.column(i).path: i for i in range(len(file.schema))}
    touched = []
    for g in range(file.metadata.num_row_groups):
        x0, x1, y0, y1 = (file.metadata.row_group(g).column(at[c]).statistics for c in CORNERS)
        if any(x0.min <= e and x1.max >= w and y0.min <= n and y1.max >= s for w, s, e, n in boxes):
            touched.append(g)
    return [(path, file.metadata, touched[i:i + 8]) for i in range(0, len(touched), 8)]


def places(job, boxes):
    path, metadata, touched = job
    # Each its own: two threads reading one open file crash.
    file = again(lambda: pq.ParquetFile(S3.open_input_file(path), metadata=metadata, pre_buffer=True))
    table = again(lambda: file.read_row_groups(touched, columns=COLUMNS))
    x, y = (pc.struct_field(table["bbox"], f) for f in ("xmin", "ymin"))
    inside = None
    for w, s, e, n in boxes:
        one = pc.and_(pc.and_(pc.greater_equal(x, w), pc.less_equal(x, e)), pc.and_(pc.greater_equal(y, s), pc.less_equal(y, n)))
        inside = one if inside is None else pc.or_(inside, one)
    sure = pc.fill_null(pc.greater_equal(table["confidence"], SURE), False)
    for r in table.filter(pc.and_(inside, sure)).to_pylist():
        what, address = r["taxonomy"] or {}, (r["addresses"] or [None])[0] or {}
        if r["operating_status"] == "permanently_closed" or not (r["names"] or {}).get("primary"):
            continue
        yield {
            "id": r["id"], "name": r["names"]["primary"], "kind": what.get("primary"), "group": (what.get("hierarchy") or [None])[0],
            "address": address.get("freeform"), "city": address.get("locality"), "country": address.get("country"),
            "lat": round(r["bbox"]["ymin"], 5), "lng": round(r["bbox"]["xmin"], 5), "sure": round(r["confidence"], 2),
        }


def main():
    boxes = json.load(open(sys.argv[1]))
    newest = max(f.base_name for f in S3.get_file_info(fs.FileSelector(BUCKET)) if f.type == fs.FileType.Directory)
    release = sys.argv[3] if len(sys.argv) > 3 else newest
    files = [f.path for f in S3.get_file_info(fs.FileSelector(f"{BUCKET}/{release}/theme=places/type=place"))]
    with ThreadPoolExecutor(12) as pool, open(sys.argv[2], "w") as out:
        jobs = [j for found in pool.map(lambda p: groups(p, boxes), files) for j in found]
        print(release, len(files), "files,", sum(len(j[2]) for j in jobs), "parts to read", flush=True)
        out.write(json.dumps({"release": release}) + "\n")
        count = 0
        for rows in pool.map(lambda j: list(places(j, boxes)), jobs):
            count += len(rows)
            out.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)
        print(count, "places")


main()
