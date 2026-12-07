"""Verify the installer and package release assets. Run from a clean Git checkout."""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import tomllib
from pathlib import Path
from zipfile import ZipFile

from release_notices import TARGET, write_notices


def verify_installer(installer):
    with tempfile.TemporaryDirectory() as temp:
        subprocess.run(["7z", "x", "-bd", f"-o{temp}", str(installer)], check=True)
        extracted = Path(temp)
        for notice in ("LICENSE", "NOTICE.md"):
            if (extracted / notice).read_bytes() != Path(notice).read_bytes():
                raise ValueError(f"The installer contains the wrong {notice}")
        with (extracted / "cnf-launcher.exe").open("rb") as launcher:
            if launcher.read(2) != b"MZ":
                raise ValueError("Missing Windows executable header")
            launcher.seek(0x3C)
            launcher.seek(int.from_bytes(launcher.read(4), "little"))
            if launcher.read(6) != b"PE\0\0\x64\x86":
                raise ValueError("Expected an AMD64 launcher in the installer")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", required=True, type=Path, help="Windows test results for this build")
    parser.add_argument("--output", required=True, type=Path, help="New directory for the release assets")
    args = parser.parse_args()
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if subprocess.check_output(["git", "status", "--porcelain"]):
        raise ValueError("Release packaging requires a clean checkout")
    config = json.loads(Path("src-tauri/tauri.conf.json").read_bytes())
    version = config["version"]
    cargo = tomllib.loads(Path("src-tauri/Cargo.toml").read_text(encoding="utf-8"))
    if version != cargo["package"]["version"]:
        raise ValueError("Tauri and Cargo versions differ")
    if os.getenv("GITHUB_EVENT_NAME") == "push" and os.environ["GITHUB_REF_NAME"] != f"v{version}":
        raise ValueError(f"The release tag must be v{version}")
    installer = Path(f"src-tauri/target/{TARGET}/release/bundle/nsis") / f"{config['productName']}_{version}_x64-setup.exe"
    verify_installer(installer)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as temp:
        assets = Path(temp) / "assets"
        assets.mkdir()
        shutil.copyfile(installer, assets / f"cnf-launcher-{version}-windows-x64-setup.exe")
        for name in ("LICENSE", "NOTICE.md"):
            shutil.copyfile(name, assets / name)
        shutil.copyfile(args.results, assets / "windows-results.md")
        source = assets / f"cnf-launcher-source-{commit}.zip"
        subprocess.run(["git", "archive", "--format=zip", "--prefix=cnf-launcher/",
                        f"--output={source}", commit], check=True)
        with ZipFile(source) as archive:
            if archive.comment.decode() != commit or archive.testzip() is not None:
                raise ValueError("Source archive verification failed")
        notices = assets / "third-party-licenses.zip"
        write_notices(notices)
        with ZipFile(notices) as archive:
            if archive.testzip() is not None:
                raise ValueError("Dependency notice archive verification failed")
        manifest = []
        for file in sorted(assets.iterdir()):
            with file.open("rb") as stream:
                manifest.append(f"{hashlib.file_digest(stream, 'sha256').hexdigest()}  {file.name}")
        (assets / "SHA256SUMS.txt").write_text("\n".join(manifest) + "\n", encoding="ascii", newline="\n")
        assets.rename(args.output)
    print(f"Packaged CNF Launcher {version} from {commit} in {args.output}")


if __name__ == "__main__":
    main()
