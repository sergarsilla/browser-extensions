#!/usr/bin/env python3
"""CI helper: sign unreleased extension versions and publish them for Firefox auto-update.

  release.py bump-if-changed <ext>   bump the patch version if <ext>/ has uncommitted changes
  release.py rebuild-updates         regenerate updates.json from the GitHub releases
  release.py publish                 for every <ext>/manifest.json whose version has no
                                     "<ext>-v<version>" release yet: inject update_url,
                                     sign on AMO (unlisted), create the GitHub release with
                                     the .xpi and record it in updates.json

Environment: GITHUB_REPOSITORY (owner/repo), WEB_EXT_API_KEY, WEB_EXT_API_SECRET and a gh
CLI token (GH_TOKEN). Firefox fetches updates.json from the default branch, so the repo
must be public for auto-update to work.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UPDATES = ROOT / "updates.json"
KEEP_VERSIONS = 3
# Sources that are not needed inside the signed package.
IGNORE = ["icons/*.svg", "icons/state/*.svg"]


def run(*args: str, **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(args, check=True, text=True, **kwargs)


def extensions() -> list[Path]:
    return sorted(p.parent for p in ROOT.glob("*/manifest.json"))


def bump_if_changed(name: str) -> None:
    status = run("git", "status", "--porcelain", "--", name, cwd=ROOT, capture_output=True).stdout
    if not status.strip():
        print(f"{name}: no changes")
        return
    path = ROOT / name / "manifest.json"
    manifest = json.loads(path.read_text())
    major, minor, patch = (int(p) for p in manifest["version"].split("."))
    manifest["version"] = f"{major}.{minor}.{patch + 1}"
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print(f"{name}: bumped to {manifest['version']}")


def release_exists(tag: str) -> bool:
    return subprocess.run(["gh", "release", "view", tag], cwd=ROOT, capture_output=True).returncode == 0


def sign_and_release(ext: Path, manifest: dict, update_url: str, tag: str) -> None:
    version = manifest["version"]
    with tempfile.TemporaryDirectory() as tmp:
        build = Path(tmp) / ext.name
        shutil.copytree(ext, build)
        manifest["browser_specific_settings"]["gecko"]["update_url"] = update_url
        (build / "manifest.json").write_text(json.dumps(manifest, indent=2))
        artifacts = Path(tmp) / "artifacts"
        run("npx", "--yes", "web-ext@latest", "sign", "--channel=unlisted",
            f"--source-dir={build}", f"--artifacts-dir={artifacts}",
            "--ignore-files", *IGNORE)
        xpi = Path(tmp) / f"{ext.name}-{version}.xpi"
        next(artifacts.glob("*.xpi")).rename(xpi)
        run("gh", "release", "create", tag, str(xpi), "--title", f"{manifest['name']} {version}",
            "--notes", f"Signed Firefox build of {ext.name} {version}.", cwd=ROOT)


def publish() -> None:
    repo = os.environ["GITHUB_REPOSITORY"]
    update_url = f"https://raw.githubusercontent.com/{repo}/HEAD/updates.json"
    updates = json.loads(UPDATES.read_text()) if UPDATES.exists() else {"addons": {}}

    pending = []
    for ext in extensions():
        manifest = json.loads((ext / "manifest.json").read_text())
        version = manifest["version"]
        addon_id = manifest["browser_specific_settings"]["gecko"]["id"]
        tag = f"{ext.name}-v{version}"
        link = f"https://github.com/{repo}/releases/download/{tag}/{ext.name}-{version}.xpi"
        entries = updates["addons"].setdefault(addon_id, {"updates": []})["updates"]
        if release_exists(tag):
            # Self-heal an updates.json that missed a release from an interrupted run.
            if not any(e["version"] == version for e in entries):
                entries.append({"version": version, "update_link": link})
            print(f"{tag}: already released")
            continue
        pending.append((ext, manifest, tag, entries, {"version": version, "update_link": link}))

    # AMO review waits dominate, so sign everything concurrently.
    failures = []
    with ThreadPoolExecutor(max_workers=max(1, len(pending))) as pool:
        futures = {pool.submit(sign_and_release, ext, manifest, update_url, tag): (tag, entries, entry)
                   for ext, manifest, tag, entries, entry in pending}
        for future in as_completed(futures):
            tag, entries, entry = futures[future]
            try:
                future.result()
            except subprocess.CalledProcessError as err:
                failures.append(tag)
                print(f"{tag}: FAILED ({err})")
                continue
            entries.append(entry)
            del entries[:-KEEP_VERSIONS]
            print(f"{tag}: published")

    UPDATES.write_text(json.dumps(updates, indent=2) + "\n")
    if failures:
        sys.exit(f"failed: {', '.join(failures)}")


def rebuild_updates() -> None:
    """Regenerate updates.json from the GitHub releases, the source of truth."""
    repo = os.environ["GITHUB_REPOSITORY"]
    ids = {ext.name: json.loads((ext / "manifest.json").read_text())["browser_specific_settings"]["gecko"]["id"]
           for ext in extensions()}
    tags = json.loads(run("gh", "release", "list", "--limit", "1000", "--json", "tagName",
                          cwd=ROOT, capture_output=True).stdout)
    versions: dict[str, list[str]] = {}
    for tag in (t["tagName"] for t in tags):
        name, _, version = tag.rpartition("-v")
        if name in ids:
            versions.setdefault(name, []).append(version)
    addons = {}
    for name, found in sorted(versions.items()):
        found.sort(key=lambda v: tuple(int(p) for p in v.split(".")))
        addons[ids[name]] = {"updates": [
            {"version": v, "update_link": f"https://github.com/{repo}/releases/download/{name}-v{v}/{name}-{v}.xpi"}
            for v in found[-KEEP_VERSIONS:]
        ]}
    UPDATES.write_text(json.dumps({"addons": addons}, indent=2) + "\n")
    print(f"updates.json: {', '.join(f'{n} {v[-1]}' for n, v in sorted(versions.items()))}")


def main() -> None:
    if len(sys.argv) == 3 and sys.argv[1] == "bump-if-changed":
        bump_if_changed(sys.argv[2])
    elif len(sys.argv) == 2 and sys.argv[1] == "publish":
        publish()
    elif len(sys.argv) == 2 and sys.argv[1] == "rebuild-updates":
        rebuild_updates()
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
