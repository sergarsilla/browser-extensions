#!/usr/bin/env python3
"""Regenerate the data bundled in site-info/data and site-info/icons/flags.

Sources (all free, licences in site-info/data/NOTICE.md):
  - Technology fingerprints: enthec/webappanalyzer (GPL-3.0)
  - IP -> country: DB-IP IP-to-Country Lite (CC BY 4.0)
  - IP -> ASN, used to tag CDN ranges: iptoasn.com (PDDL)
  - CloudFront ranges: AWS ip-ranges.json
  - Flags: lipis/flag-icons (MIT), rendered with rsvg-convert + ImageMagick

Usage: tools/update-data.py [--skip-flags]
Run monthly; the geo data drifts as address blocks change hands.
"""

import argparse
import csv
import datetime as dt
import gzip
import io
import ipaddress
import json
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site-info" / "data"
FLAGS = ROOT / "site-info" / "icons" / "flags"

WAPPALYZER_TAR = "https://codeload.github.com/enthec/webappanalyzer/tar.gz/refs/heads/main"
FLAGS_TAR = "https://codeload.github.com/lipis/flag-icons/tar.gz/refs/heads/main"
DBIP_URL = "https://download.db-ip.com/free/dbip-country-lite-{month}.csv.gz"
IP2ASN_URL = "https://iptoasn.com/data/ip2asn-{family}.tsv.gz"
AWS_RANGES = "https://ip-ranges.amazonaws.com/ip-ranges.json"

# ASNs whose address space is (almost) only CDN / reverse-proxy edge, so a
# page served from them hides the origin. Hosting ASNs (AWS, Azure, OVH...)
# are deliberately absent: those are real servers and get a country flag.
CDN_ASNS = {
    "Cloudflare": [13335, 209242],
    "Akamai": [20940, 16625, 21342, 21399, 32787, 35994, 33905, 12222],
    "Fastly": [54113],
    "Imperva": [19551],
    "Sucuri": [30148],
    "CDN77": [60068],
    "Bunny": [200325],
    "Gcore": [199524],
    "DDoS-Guard": [57724],
    "Qrator": [200449],
    "Google": [15169],
}

# Fields the matcher uses; descriptions, pricing and icons are dropped.
TECH_FIELDS = (
    "cats", "website", "cpe", "implies", "requires", "requiresCategory", "excludes",
    "url", "html", "text", "css", "scriptSrc", "scripts", "meta", "headers",
    "cookies", "js", "dom", "xhr", "dns", "certIssuer", "robots", "probe",
)

USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) site-info-data-builder"


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=180) as response:
        return response.read()


def build_technologies(tmp: Path) -> None:
    tarfile.open(fileobj=io.BytesIO(fetch(WAPPALYZER_TAR))).extractall(tmp / "wa", filter="data")
    src = next((tmp / "wa").iterdir()) / "src"
    technologies = {}
    for path in sorted((src / "technologies").glob("*.json")):
        for name, tech in json.loads(path.read_text()).items():
            technologies[name] = {k: tech[k] for k in TECH_FIELDS if k in tech}
    categories = {cid: cat["name"] for cid, cat in json.loads((src / "categories.json").read_text()).items()}
    (DATA / "technologies.json").write_text(json.dumps(technologies, separators=(",", ":")))
    (DATA / "categories.json").write_text(json.dumps(categories, separators=(",", ":")))
    print(f"technologies: {len(technologies)}, categories: {len(categories)}")


def build_flags(tmp: Path) -> None:
    if not shutil.which("rsvg-convert") or not shutil.which("magick"):
        sys.exit("rsvg-convert and magick are required for flags (or pass --skip-flags)")
    tarfile.open(fileobj=io.BytesIO(fetch(FLAGS_TAR))).extractall(tmp / "fi", filter="data")
    svgs = next((tmp / "fi").iterdir()) / "flags" / "4x3"
    FLAGS.mkdir(parents=True, exist_ok=True)
    count = 0
    for svg in sorted(svgs.glob("??.svg")):
        for size in (16, 32):
            out = FLAGS / f"{svg.stem}-{size}.png"
            # 4:3 flag centred on a transparent square canvas, with a hairline
            # border so white flags stay visible on light toolbars.
            raster = tmp / "flag.png"
            inner = size - 2
            subprocess.run(["rsvg-convert", "-w", str(inner), "-h", str(inner * 3 // 4), str(svg), "-o", str(raster)], check=True)
            subprocess.run(
                ["magick", str(raster), "-bordercolor", "#0000004d", "-border", "1", "-background", "none",
                 "-gravity", "center", "-extent", f"{size}x{size}", "-strip", f"PNG32:{out}"],
                check=True,
            )
        count += 1
    print(f"flags: {count}")


def dbip_rows() -> list[tuple[str, str, str]]:
    today = dt.date.today().replace(day=1)
    for month in (today, (today - dt.timedelta(days=1)).replace(day=1)):
        try:
            raw = fetch(DBIP_URL.format(month=month.strftime("%Y-%m")))
            break
        except Exception as err:  # the new month is published a few days late
            print(f"db-ip {month:%Y-%m} unavailable: {err}")
    else:
        sys.exit("could not download DB-IP country lite")
    return [tuple(row) for row in csv.reader(io.StringIO(gzip.decompress(raw).decode()))]


def cdn_ranges() -> list[tuple[str, str, str]]:
    by_asn = {asn: name for name, asns in CDN_ASNS.items() for asn in asns}
    ranges, seen_names = [], {}
    for family in ("v4", "v6"):
        for line in gzip.decompress(fetch(IP2ASN_URL.format(family=family))).decode().splitlines():
            start, end, asn, _country, description = line.split("\t")
            name = by_asn.get(int(asn))
            if name:
                ranges.append((start, end, name))
                seen_names.setdefault(int(asn), description)
    aws = json.loads(fetch(AWS_RANGES))
    for prefix in aws["prefixes"] + aws["ipv6_prefixes"]:
        if prefix["service"] == "CLOUDFRONT":
            net = ipaddress.ip_network(prefix.get("ip_prefix") or prefix["ipv6_prefix"])
            ranges.append((str(net[0]), str(net[-1]), "CloudFront"))
    for asn, description in sorted(seen_names.items()):
        print(f"  CDN AS{asn}: {description}")
    return ranges


def to_key(address: str, version: int) -> int:
    value = int(ipaddress.ip_address(address))
    return value if version == 4 else value >> 64


def write_table(version: int, intervals: list[tuple[int, int, int]], path: Path) -> None:
    """Writes a sorted boundary table: [count][starts][label ids].

    IPv4 starts are uint32; IPv6 starts are the upper 64 bits as two uint32
    (hi, lo). Label 0 means "no data" and fills gaps between ranges.
    """
    starts, labels, cursor = [], [], 0
    limit = 1 << (32 if version == 4 else 64)

    def emit(key: int, label: int) -> None:
        if not labels or labels[-1] != label:
            starts.append(key)
            labels.append(label)

    for start, end, label in sorted(intervals):
        if end < cursor:
            continue  # fully covered by an earlier (higher-priority) range
        if start > cursor:
            emit(cursor, 0)
        emit(max(start, cursor), label)
        cursor = end + 1
    if cursor < limit:
        emit(cursor, 0)
    out = bytearray(struct.pack("<I", len(starts)))
    for start in starts:
        out += struct.pack("<I", start) if version == 4 else struct.pack("<II", start >> 32, start & 0xFFFFFFFF)
    out += struct.pack(f"<{len(labels)}H", *labels)
    path.write_bytes(bytes(out))
    print(f"{path.name}: {len(starts)} boundaries, {len(out) // 1024} KiB")


def build_geo() -> None:
    labels = [""]
    index = {}

    def label_id(label: str) -> int:
        if label not in index:
            index[label] = len(labels)
            labels.append(label)
        return index[label]

    per_version: dict[int, list[tuple[int, int, int]]] = {4: [], 6: []}
    cdn = cdn_ranges()
    cdn_by_version: dict[int, list[tuple[int, int, int]]] = {4: [], 6: []}
    for start, end, name in cdn:
        version = ipaddress.ip_address(start).version
        cdn_by_version[version].append((to_key(start, version), to_key(end, version), label_id(f"cdn:{name}")))
    for start, end, country in dbip_rows():
        version = ipaddress.ip_address(start).version
        per_version[version].append((to_key(start, version), to_key(end, version), label_id(country.upper())))

    for version in (4, 6):
        # CDN ranges win: split country ranges around them.
        cdn_sorted = sorted(cdn_by_version[version])
        merged = []
        for start, end, label in sorted(per_version[version]):
            pieces = [(start, end)]
            for c_start, c_end, _ in cdn_sorted:
                if c_start > end:
                    break
                if c_end < start:
                    continue
                next_pieces = []
                for p_start, p_end in pieces:
                    if c_end < p_start or c_start > p_end:
                        next_pieces.append((p_start, p_end))
                        continue
                    if p_start < c_start:
                        next_pieces.append((p_start, c_start - 1))
                    if c_end < p_end:
                        next_pieces.append((c_end + 1, p_end))
                pieces = next_pieces
            merged.extend((s, e, label) for s, e in pieces)
        merged.extend(cdn_sorted)
        write_table(version, merged, DATA / f"geo{version}.bin")
    (DATA / "geo-labels.json").write_text(json.dumps(labels))
    (DATA / "geo-version.txt").write_text(dt.date.today().isoformat() + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--skip-flags", action="store_true", help="keep the existing flag PNGs")
    args = parser.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        build_technologies(Path(tmp))
        build_geo()
        if not args.skip_flags:
            build_flags(Path(tmp))


if __name__ == "__main__":
    main()
