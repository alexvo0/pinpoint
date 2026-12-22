"""Downloads every place that could be a McDonald's from one Overture Maps release.

    pip install pyarrow
    python scripts/import/overture/mcdonalds.py 2026-12-16.0

Reads the public bucket without an account and takes about 25 minutes. Writes candidates.json beside
this file (not committed). `npm run import -- build mcdonalds` then cleans it.
"""

import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq

NAMES = (
    r"(?i)mc ?donald|macdonald.?s|^mcd |^mcdo|макдоналд|マクドナルド|麦当劳|麥當勞|맥도날드"
    r"|ماكدونالدز|מקדונלד|แมคโดนัลด์"
)
COLUMNS = [
    "id", "confidence", "brand", "addresses", "names.primary", "sources",
    "operating_status", "taxonomy.primary", "bbox",
]
S3 = fs.S3FileSystem(anonymous=True, region="us-west-2")


def read_group(file, group, columns):
    for attempt in range(4):
        try:
            return file.read_row_group(group, columns=columns)
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2)


def candidates(path):
    file = pq.ParquetFile(S3.open_input_file(path), pre_buffer=True)
    found = []
    for group in range(file.metadata.num_row_groups):
        # Most groups hold no McDonald's, so look at the two small columns first.
        table = read_group(file, group, ["brand.wikidata", "names.primary"])
        brand = table["brand"].combine_chunks().field("wikidata")
        name = table["names"].combine_chunks().field("primary")
        mask = pc.or_(
            pc.fill_null(pc.equal(brand, "Q38076"), False),
            pc.fill_null(pc.match_substring_regex(name, NAMES), False),
        )
        if pc.any(mask).as_py():
            found += read_group(file, group, COLUMNS).filter(mask).to_pylist()
    return found


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    release = sys.argv[1]
    folder = f"overturemaps-us-west-2/release/{release}/theme=places/type=place"
    paths = [f.path for f in S3.get_file_info(fs.FileSelector(folder)) if f.path.endswith(".parquet")]
    with ThreadPoolExecutor(16) as pool:
        # A file that fails stops the run: a silent gap would look like closed restaurants.
        rows = [row for part in pool.map(candidates, paths) for row in part]
    output = Path(__file__).with_name("candidates.json")
    output.write_text(json.dumps({"release": release, "rows": rows}, ensure_ascii=False, default=str))
    print(f"{len(rows)} candidates written to {output}")


if __name__ == "__main__":
    main()
