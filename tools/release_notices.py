"""Collect notices from the same package inputs as the Windows release build."""

import hashlib
import io
import json
import os
import re
import subprocess
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile


TARGET = "x86_64-pc-windows-msvc"
NOTICE = re.compile(r"^(unlicen[cs]e|licen[cs]e|notice|copyright|copying)([._-]|$)", re.I)
WEBVIEW_SDK = "1.0.3800.47"
WEBVIEW_HASH = "56c9f26bdd07916a2d1949fb58a5c7e434dfa1173577dca879206050c4e718db"


def download(url, digest):
    with urlopen(url, timeout=90) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected SHA-256 for {url}")
    return data


def license_files(directory):
    return sorted(p for p in directory.rglob("*") if p.is_file() and NOTICE.match(p.name))


def cargo_fallback(name, version, directory):
    # These published crates omit the license file from their source archives.
    if (name, version) == ("selectors", "0.41.0"):
        url = "https://www.mozilla.org/media/MPL/2.0/index.815ca599c9df.txt"
        digest = "fab3dd6bdab226f1c08630b1dd917e11fcb4ec5e1e020e2c16f83a0a13863e85"
    else:
        sources = {
            "alloc-stdlib": ("dropbox/rust-alloc-no-stdlib", "c0c56f26d9c051cac4d200c34c84e7ae9aaa853e01a982a1df08b09931e518ae"),
            **dict.fromkeys(("webview2-com", "webview2-com-sys", "webview2-com-macros"),
                            ("wravery/webview2-rs", "0dcf41516e608bbcb6cdc5229feb7b86fe4a643b85e7df251133c93408fdac73")),
        }
        if name not in sources:
            raise ValueError(f"Missing license for {name} {version}")
        repository, digest = sources[name]
        commit = json.loads((directory / ".cargo_vcs_info.json").read_bytes())["git"]["sha1"]
        url = f"https://raw.githubusercontent.com/{repository}/{commit}/LICENSE"
    return download(url, digest)


def cargo_notices(archive, index):
    metadata = json.loads(subprocess.check_output([
        "cargo", "metadata", "--locked", "--format-version", "1",
        "--manifest-path", "src-tauri/Cargo.toml", "--filter-platform", TARGET,
        "--features", "custom-protocol",
    ]))
    nodes = {node["id"]: node for node in metadata["resolve"]["nodes"]}
    packages = {p["id"]: p for p in metadata["packages"]}
    root = metadata["resolve"]["root"]
    seen = {root}
    pending = [root]
    while pending:
        for dep in nodes[pending.pop()]["deps"]:
            if dep["pkg"] not in seen and any(k["kind"] is None for k in dep["dep_kinds"]):
                seen.add(dep["pkg"])
                pending.append(dep["pkg"])

    for package_id in sorted(seen - {root}):
        package = packages[package_id]
        name, version = package["name"], package["version"]
        directory = Path(package["manifest_path"]).parent
        prefix = f"cargo/{name}-{version}"
        files = set(license_files(directory))
        if package["license_file"]:
            files.add(directory / package["license_file"])
        if files:
            for path in sorted(files):
                archive.write(path, f"{prefix}/{path.relative_to(directory).as_posix()}")
        else:
            archive.writestr(f"{prefix}/LICENSE", cargo_fallback(name, version, directory))
        source = f"https://crates.io/api/v1/crates/{name}/{version}/download"
        index.append(f"- [{name} {version}]({source}) — {package['license'] or 'see license file'}")
        if name == "webview2-com-sys":
            webview_notices(archive, index, directory)


def webview_notices(archive, index, directory):
    url = (f"https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{WEBVIEW_SDK}/"
           f"microsoft.web.webview2.{WEBVIEW_SDK}.nupkg")
    with ZipFile(io.BytesIO(download(url, WEBVIEW_HASH))) as sdk:
        if sdk.read("build/native/x64/WebView2LoaderStatic.lib") != (directory / "x64/WebView2LoaderStatic.lib").read_bytes():
            raise ValueError("The WebView2 SDK does not match the linked x64 loader")
        for name in ("LICENSE.txt", "NOTICE.txt"):
            archive.writestr(f"microsoft/WebView2-{WEBVIEW_SDK}/{name}", sdk.read(name))
    index.append(f"- [Microsoft WebView2 Loader {WEBVIEW_SDK}]({url})")


def write_notices(output):
    index = ["# Third-party notices", "", "## Windows Cargo packages and corresponding source", ""]
    with ZipFile(output, "x", ZIP_DEFLATED, strict_timestamps=False) as archive:
        cargo_notices(archive, index)
        index.extend(["", "## Renderer packages", ""])
        packages = json.loads(Path("package-lock.json").read_bytes())["packages"]
        for location, package in packages.items():
            # Vite also generates a module preload helper in the production renderer.
            if not location or (package.get("dev") and location != "node_modules/vite"):
                continue
            directory = Path(location)
            installed = json.loads((directory / "package.json").read_bytes())
            version = package["version"]
            if installed["version"] != version:
                raise ValueError(f"Installed version differs from the lockfile for {location}")
            name = installed["name"]
            files = [p for p in directory.iterdir() if p.is_file() and NOTICE.match(p.name)]
            if not files:
                raise ValueError(f"Missing license for {name} {version}")
            for path in files:
                archive.write(path, f"npm/{location.removeprefix('node_modules/')}-{version}/{path.name}")
            index.append(f"- [{name} {version}]({package['resolved']}) — {package['license']}")

        # Tauri CLI 2.13.0 downloads these exact tool versions on a clean Windows runner.
        tools = Path(os.environ["LOCALAPPDATA"]) / "tauri"
        nsis = "NSIS-3.13"
        plugin = "nsis_tauri_utils-0.6.1"
        archive.write(tools / nsis / "COPYING", f"installer/{nsis}/COPYING")
        for name in ("LICENSE_APACHE-2.0", "LICENSE_MIT"):
            archive.write(tools / "NSIS-plugins" / plugin / name, f"installer/{plugin}/{name}")
        index.extend(["", "## Installer and standard library", "",
                      "- [NSIS 3.13 and its plug-ins](https://sourceforge.net/projects/nsis/files/NSIS%203/3.13/)",
                      "- [Tauri NSIS utilities 0.6.1](https://github.com/tauri-apps/nsis-tauri-utils/tree/nsis_tauri_utils-v0.6.1)"])
        sysroot = subprocess.check_output(["rustc", "--print", "sysroot"], text=True).strip()
        rust_version = subprocess.check_output(["rustc", "--version"], text=True).split()[1]
        docs = Path(sysroot) / "share/doc/rust"
        archive.write(docs / "COPYRIGHT-library.html", f"rust-runtime/{rust_version}/COPYRIGHT-library.html")
        licenses = sorted((docs / "licenses").glob("*.txt"))
        if not licenses:
            raise ValueError("Rust standard library license files are missing")
        for path in licenses:
            archive.write(path, f"rust-runtime/{rust_version}/licenses/{path.name}")
        index.append(f"- [Rust standard library {rust_version}](https://github.com/rust-lang/rust/tree/{rust_version}/library)")
        archive.writestr("INDEX.md", "\n".join(index) + "\n")
