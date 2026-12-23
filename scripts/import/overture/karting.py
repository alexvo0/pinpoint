"""Downloads every place that could be a karting track from one Overture Maps release.

    pip install pyarrow
    python scripts/import/overture/karting.py 2026-12-16.0

Reads the public bucket without an account and takes about 10 minutes. Writes karting-candidates.json
beside this file (not committed). `npm run import -- build karting-tracks` then cleans it.
"""

import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.fs as fs
import pyarrow.parquet as pq

NAMES = r"(?i)kart|karting|cart(ing)? (track|circuit|centre|center)|kartbaan|kartodrom|kartódrom|karthalle|カート|卡丁"
COLUMNS = ["id", "confidence", "addresses", "names.primary", "taxonomy", "websites", "operating_status", "bbox"]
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
        table = read_group(file, group, ["names.primary", "taxonomy.primary"])
        name = table["names"].combine_chunks().field("primary")
        kind = table["taxonomy"].combine_chunks().field("primary")
        mask = pc.or_(
            pc.fill_null(pc.match_substring_regex(name, NAMES), False),
            pc.fill_null(pc.match_substring_regex(kind, "kart"), False),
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
        # A file that fails stops the run: a silent gap would look like closed tracks.
        rows = [row for part in pool.map(candidates, paths) for row in part]
    output = Path(__file__).with_name("karting-candidates.json")
    output.write_text(json.dumps({"release": release, "rows": rows}, ensure_ascii=False, default=str))
    print(f"{len(rows)} candidates written to {output}")


if __name__ == "__main__":
    main()
