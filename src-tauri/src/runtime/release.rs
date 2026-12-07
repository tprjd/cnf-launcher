use std::fs::{self, File};
use std::io::{self, Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Duration;

use regex::Regex;
use reqwest::{Url, blocking::Client};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tempfile::TempDir;

pub use crate::settings::runtime_version as installed_version;

use super::{LauncherError, PackageKind};

// GitHub keeps this repository ID when the runtime moves to a new owner.
const LATEST_URL: &str = "https://api.github.com/repositories/1484590534/releases/latest";
static VERSION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"([0-9]+)\.([0-9]+)\.([0-9]+)").unwrap());
static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^#{2,4}\s+(.+)").unwrap());
static BULLET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:[0-9]+\.|[-*])\s+(.+)").unwrap());
static LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[([^\]]+)\]\([^)]*\)").unwrap());

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAsset {
    release_id: u64,
    id: u64,
    tag: String,
    name: String,
    #[serde(skip)]
    url: Url,
    kind: PackageKind,
    size: u64,
    #[serde(skip)]
    sha256: String,
    notes: ReleaseNotes,
}

impl ReleaseAsset {
    pub fn release_id(&self) -> u64 {
        self.release_id
    }

    pub fn id(&self) -> u64 {
        self.id
    }

    pub fn tag(&self) -> &str {
        &self.tag
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn kind(&self) -> PackageKind {
        self.kind
    }

    pub fn size(&self) -> u64 {
        self.size
    }

    pub fn sha256(&self) -> &str {
        &self.sha256
    }

    pub fn notes(&self) -> &ReleaseNotes {
        &self.notes
    }

    pub fn is_newer_than(&self, installed: &str) -> bool {
        version(&self.tag) > version(installed)
    }
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseNotes {
    pub cache_impact: String,
    pub sections: Vec<NoteSection>,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct NoteSection {
    pub title: String,
    pub items: Vec<String>,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct DownloadProgress {
    pub received: u64,
    pub total: u64,
}

#[derive(Debug)]
pub struct VerifiedPackage {
    _directory: TempDir,
    path: PathBuf,
    asset: ReleaseAsset,
}

impl VerifiedPackage {
    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn kind(&self) -> PackageKind {
        self.asset.kind()
    }

    pub fn asset(&self) -> &ReleaseAsset {
        &self.asset
    }

    pub fn open_verified(&self) -> Result<File, LauncherError> {
        let mut options = File::options();
        options.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;

            // Share only read access so the verified handle can be used for extraction.
            options.share_mode(FILE_SHARE_READ);
        }
        let mut file = options
            .open(&self.path)
            .map_err(|error| format!("Cannot open the staged CNF package. {error}"))?;
        verify_transfer(&self.asset, &mut file, io::sink(), |_| {})?;
        file.rewind()
            .map_err(|error| format!("Cannot read the staged CNF package. {error}"))?;
        Ok(file)
    }
}

#[derive(Deserialize)]
struct GitHubRelease {
    id: u64,
    tag_name: String,
    draft: bool,
    prerelease: bool,
    body: Option<String>,
    assets: Vec<GitHubAsset>,
}

#[derive(Deserialize)]
struct GitHubAsset {
    id: u64,
    name: String,
    browser_download_url: Option<String>,
    size: Option<u64>,
    digest: Option<String>,
}

pub fn latest(kind: PackageKind) -> Result<ReleaseAsset, LauncherError> {
    let response = client()?
        .get(LATEST_URL)
        .header("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(30))
        .send()
        .and_then(reqwest::blocking::Response::error_for_status)
        .map_err(|error| format!("Cannot check for CNF runtime releases. {error}"))?;

    const LIMIT: u64 = 2 * 1024 * 1024;
    let mut body = String::new();
    response
        .take(LIMIT + 1)
        .read_to_string(&mut body)
        .map_err(|error| format!("Cannot read CNF release information. {error}"))?;
    if body.len() as u64 > LIMIT {
        return Err("The CNF release information is too large.".into());
    }
    select(&body, kind)
}

pub fn select(metadata: &str, kind: PackageKind) -> Result<ReleaseAsset, LauncherError> {
    let release: GitHubRelease = serde_json::from_str(metadata)
        .map_err(|error| format!("Cannot read CNF release information. {error}"))?;
    if release.draft || release.prerelease || version(&release.tag_name).is_none() {
        return Err("GitHub did not return a stable CNF runtime release.".into());
    }

    let suffix = match kind {
        PackageKind::Full => "-full.zip",
        PackageKind::Update => "-update.zip",
    };
    let asset = release
        .assets
        .into_iter()
        .find(|asset| {
            let name = asset.name.to_ascii_lowercase();
            name.ends_with(suffix) && name.contains("windows") && !name.contains("amd")
        })
        .ok_or_else(|| format!("The latest release has no Windows package ending in {suffix}."))?;

    let sha256 = asset
        .digest
        .as_deref()
        .filter(|value| !value.is_empty())
        .ok_or("The release does not provide a SHA-256 checksum for this package.")?
        .strip_prefix("sha256:")
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .ok_or("The release provides an invalid SHA-256 checksum for this package.")?
        .to_ascii_lowercase();
    let size = asset
        .size
        .filter(|size| *size > 0)
        .ok_or("The release does not provide a valid package size.")?;
    let url = asset
        .browser_download_url
        .and_then(|url| Url::parse(&url).ok())
        .filter(|url| {
            url.scheme() == "https"
                && url.host_str() == Some("github.com")
                && url.port().is_none()
                && url.username().is_empty()
                && url.password().is_none()
                && [
                    "/larpcity/larp/releases/download/",
                    "/gamingwithhomie/larp/releases/download/",
                ]
                .iter()
                .any(|prefix| url.path().starts_with(prefix))
        })
        .ok_or("The release does not provide a valid package download address.")?;

    Ok(ReleaseAsset {
        release_id: release.id,
        id: asset.id,
        tag: release.tag_name,
        name: asset.name,
        url,
        kind,
        size,
        sha256,
        notes: parse_notes(release.body.as_deref().unwrap_or_default()),
    })
}

pub fn download_verified(
    asset: &ReleaseAsset,
    staging: &Path,
) -> Result<VerifiedPackage, LauncherError> {
    download_with_progress(asset, staging, |_| {})
}

pub(super) fn download_with_progress(
    asset: &ReleaseAsset,
    staging: &Path,
    progress: impl FnMut(DownloadProgress),
) -> Result<VerifiedPackage, LauncherError> {
    let response = client()?
        .get(asset.url.clone())
        .send()
        .and_then(reqwest::blocking::Response::error_for_status)
        .map_err(|error| format!("Cannot download the CNF package. {error}"))?;
    stage_verified(asset, staging, response, progress)
}

pub fn stage_verified(
    asset: &ReleaseAsset,
    staging: &Path,
    input: impl Read,
    progress: impl FnMut(DownloadProgress),
) -> Result<VerifiedPackage, LauncherError> {
    fs::create_dir_all(staging).map_err(stage_error)?;
    let directory = tempfile::tempdir_in(staging).map_err(stage_error)?;
    let partial = directory.path().join("package.partial");
    let path = directory.path().join("package.zip");
    let mut output = File::create_new(&partial).map_err(stage_error)?;
    verify_transfer(asset, input, &mut output, progress)?;
    output.sync_all().map_err(stage_error)?;
    drop(output);
    fs::rename(partial, &path).map_err(stage_error)?;
    Ok(VerifiedPackage {
        _directory: directory,
        path,
        asset: asset.clone(),
    })
}

fn stage_error(error: io::Error) -> LauncherError {
    LauncherError(format!("Cannot stage the CNF package. {error}"))
}

fn verify_transfer(
    asset: &ReleaseAsset,
    mut input: impl Read,
    mut output: impl Write,
    mut progress: impl FnMut(DownloadProgress),
) -> Result<(), LauncherError> {
    let mut buffer = [0; 64 * 1024];
    let mut hasher = Sha256::new();
    let mut received = 0;
    loop {
        let count = match input.read(&mut buffer) {
            Ok(0) => break,
            Ok(count) => count,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => {
                return Err(LauncherError(format!(
                    "Cannot read the CNF package. {error}"
                )));
            }
        };
        received += count as u64;
        if received > asset.size {
            break;
        }
        let chunk = &buffer[..count];
        output.write_all(chunk).map_err(stage_error)?;
        hasher.update(chunk);
        progress(DownloadProgress {
            received,
            total: asset.size,
        });
    }
    if received != asset.size {
        return Err("The CNF package size differs from the published size.".into());
    }
    if hex::encode(hasher.finalize()) != asset.sha256 {
        return Err("The CNF package does not match the published SHA-256 checksum.".into());
    }
    Ok(())
}

pub(super) fn version(text: &str) -> Option<(u64, u64, u64)> {
    let parts = VERSION.captures(text)?;
    Some((
        parts[1].parse().ok()?,
        parts[2].parse().ok()?,
        parts[3].parse().ok()?,
    ))
}

fn client() -> Result<Client, LauncherError> {
    Client::builder()
        .user_agent("CNFLauncher")
        .https_only(true)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| {
            LauncherError(format!(
                "Cannot set up the CNF download connection. {error}"
            ))
        })
}

fn clean_note(text: &str, limit: usize) -> String {
    LINK.replace_all(text.trim_start_matches('>').trim(), "$1")
        .replace("**", "")
        .replace('`', "")
        .trim()
        .chars()
        .take(limit)
        .collect()
}

fn parse_notes(body: &str) -> ReleaseNotes {
    let mut notes = ReleaseNotes::default();
    let mut section = NoteSection::default();
    for line in body.lines().map(str::trim) {
        let lower = line.to_ascii_lowercase();
        if notes.cache_impact.is_empty()
            && lower.contains("cache")
            && ["full", "none", "recompile"]
                .iter()
                .any(|text| lower.contains(text))
        {
            notes.cache_impact = clean_note(line, 300);
        }
        if let Some(heading) = HEADING.captures(line) {
            if !section.items.is_empty() && notes.sections.len() < 6 {
                notes.sections.push(section);
            }
            section = NoteSection {
                title: clean_note(&heading[1], 300),
                items: Vec::new(),
            };
        } else if let Some(bullet) = BULLET.captures(line) {
            let item = clean_note(&bullet[1], 240);
            if !item.is_empty() && section.items.len() < 8 {
                section.items.push(item);
            }
        }
    }
    if !section.items.is_empty() && notes.sections.len() < 6 {
        notes.sections.push(section);
    }
    notes
}
