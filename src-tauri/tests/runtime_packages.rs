use std::fs;
use std::io::{self, Read};

use cnf_launcher::runtime::{PackageKind, release};

const RELEASE: &str = r###"
{
  "id": 947,
  "tag_name": "v1.12.3",
  "prerelease": false,
  "draft": false,
  "body": "## Fixes\n- **Fixed** [flicker](https://example.test/)\n> Shader cache: **Full recompile**",
  "assets": [
    { "id": 1, "name": "larp-linux-UPDATE.zip" },
    { "id": 2, "name": "larp-windows-amd-FULL.zip" },
    { "id": 3, "name": "larp-Windows-FULL.zip", "size": 22,
      "browser_download_url": "https://github.com/gamingwithhomie/larp/releases/download/v1.12.3/full.zip",
      "digest": "sha256:8739c76e681f900923b900c9df0ef75cf421d39cabb54650c4b9ad19b6a76d85" },
    { "id": 4, "name": "larp-Windows-UPDATE.zip", "size": 22,
      "browser_download_url": "https://github.com/gamingwithhomie/larp/releases/download/v1.12.3/update.zip",
      "digest": "sha256:8739c76e681f900923b900c9df0ef75cf421d39cabb54650c4b9ad19b6a76d85" }
  ]
}
"###;

#[test]
fn selects_stable_windows_packages_and_plain_text_release_notes() {
    let full = release::select(RELEASE, PackageKind::Full).unwrap();
    let update = release::select(RELEASE, PackageKind::Update).unwrap();

    assert_eq!(full.id(), 3);
    assert_eq!(update.id(), 4);
    assert_eq!(update.release_id(), 947);
    assert_eq!(update.tag(), "v1.12.3");
    assert_eq!(update.size(), 22);
    assert_eq!(update.notes().cache_impact, "Shader cache: Full recompile");
    assert_eq!(update.notes().sections[0].title, "Fixes");
    assert_eq!(update.notes().sections[0].items, ["Fixed flicker"]);

    for field in ["prerelease", "draft"] {
        let unstable = RELEASE.replace(
            &format!("\"{field}\": false"),
            &format!("\"{field}\": true"),
        );
        assert!(release::select(&unstable, PackageKind::Full).is_err());
    }
}

const EMPTY_ZIP: [u8; 22] = [
    b'P', b'K', 5, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
];

#[test]
fn requires_a_published_sha256_checksum() {
    let published = "\"sha256:8739c76e681f900923b900c9df0ef75cf421d39cabb54650c4b9ad19b6a76d85\"";
    for (digest, expected) in [
        ("null", "does not provide a SHA-256 checksum"),
        ("\"sha256:123\"", "provides an invalid SHA-256 checksum"),
        ("\"sha1:123\"", "provides an invalid SHA-256 checksum"),
    ] {
        let metadata = RELEASE.replace(published, digest);
        let error = release::select(&metadata, PackageKind::Update).unwrap_err();
        assert!(error.to_string().contains(expected), "{error}");
    }
}

#[test]
fn compares_the_latest_tag_with_the_installed_build() {
    let runtime = tempfile::tempdir().unwrap();
    let build = runtime.path().join("BUILD.txt");
    let asset = release::select(RELEASE, PackageKind::Update).unwrap();
    for (content, installed, newer) in [
        ("\u{feff}CNF Windows v1.9.9", "v1.9.9", true),
        ("CNF Windows v1.12.3", "v1.12.3", false),
        ("CNF Windows v2.0.0", "v2.0.0", false),
    ] {
        fs::write(&build, content).unwrap();
        let version = release::installed_version(runtime.path()).unwrap();
        assert_eq!(version, installed);
        assert_eq!(asset.is_newer_than(&version), newer);
    }
}

#[test]
fn verifies_the_bound_package_and_rejects_changes_to_the_staged_archive() {
    let staging = tempfile::tempdir().unwrap();
    let asset = release::select(RELEASE, PackageKind::Update).unwrap();
    let mut progress = Vec::new();
    let package = release::stage_verified(&asset, staging.path(), &EMPTY_ZIP[..], |bytes| {
        progress.push(bytes)
    })
    .unwrap();
    assert_eq!(progress.last().unwrap().received, 22);
    assert_eq!(progress.last().unwrap().total, 22);
    assert_eq!(package.kind(), PackageKind::Update);
    assert_eq!(package.asset().id(), 4);
    assert_eq!(package.asset().release_id(), 947);

    let mut archive = Vec::new();
    package
        .open_verified()
        .unwrap()
        .read_to_end(&mut archive)
        .unwrap();
    assert_eq!(archive, EMPTY_ZIP);

    #[cfg(windows)]
    {
        let open = package.open_verified().unwrap();
        assert!(fs::write(package.path(), EMPTY_ZIP).is_err());
        drop(open);
    }

    let mut changed = EMPTY_ZIP;
    changed[5] = 1;
    fs::write(package.path(), changed).unwrap();
    let error = package.open_verified().unwrap_err();
    assert!(error.to_string().contains("SHA-256"), "{error}");
}

#[test]
fn failed_transfers_leave_no_staged_file_or_runtime_changes() {
    let workspace = tempfile::tempdir().unwrap();
    let staging = workspace.path().join("staging");
    let runtime = workspace.path().join("runtime");
    fs::create_dir(&runtime).unwrap();
    let build = runtime.join("BUILD.txt");
    fs::write(&build, b"CNF v1.2.3").unwrap();

    let asset = release::select(RELEASE, PackageKind::Update).unwrap();
    let broken_stream = (&EMPTY_ZIP[..10]).chain(BrokenConnection);
    let error = release::stage_verified(&asset, &staging, broken_stream, |_| {}).unwrap_err();
    assert!(error.to_string().contains("connection lost"), "{error}");
    let error = release::stage_verified(&asset, &staging, &EMPTY_ZIP[..10], |_| {}).unwrap_err();
    assert!(error.to_string().contains("size"), "{error}");
    let error = release::stage_verified(&asset, &staging, &[0; 22][..], |_| {}).unwrap_err();
    assert!(error.to_string().contains("SHA-256"), "{error}");

    assert!(fs::read_dir(staging).unwrap().next().is_none());
    assert_eq!(fs::read(build).unwrap(), b"CNF v1.2.3");
    assert_eq!(fs::read_dir(runtime).unwrap().count(), 1);
}

struct BrokenConnection;

impl Read for BrokenConnection {
    fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
        Err(io::Error::new(
            io::ErrorKind::ConnectionReset,
            "connection lost",
        ))
    }
}

#[test]
fn accepts_transferred_repo_and_rejects_unrelated_package_origins() {
    let canonical = include_str!("../../tests/fixtures/runtime-release-v1.2.3.json");
    for kind in [PackageKind::Full, PackageKind::Update] {
        let asset = release::select(canonical, kind).unwrap();
        assert_eq!(asset.release_id(), 471811611);
        assert_eq!(
            asset.id(),
            if kind == PackageKind::Full {
                843863390
            } else {
                843863411
            }
        );
        for origin in [
            "http://github.com/larpcity/larp",
            "https://github.com/larpcity/other",
            "https://example.test/larpcity/larp",
        ] {
            let metadata = canonical.replace("https://github.com/larpcity/larp", origin);
            assert!(release::select(&metadata, kind).is_err());
        }
    }
}
