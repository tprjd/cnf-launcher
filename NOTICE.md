# Notices

CNF Launcher is licensed under GPL-3.0-or-later. See [LICENSE](LICENSE).

The desktop screen shell, styles, and default launch command adapt [CNF Launcher by dexifried and contributors](https://github.com/dexifried/cnf-launcher/tree/e1d745e6b5a9b01e06fd385114bfa1d01fd4cf9a). Its frontend derives from [Mandy (Leonida) by ProjectLeonida and contributors](https://github.com/ProjectLeonida/mandy). Both sources are licensed under GPL-3.0-or-later.

This build uses a launcher icon and CSS background made for this rewrite. It uses no upstream images, game assets, or preset profile pictures.

## Distributing a Windows build

Keep the setup EXE, the corresponding source, `LICENSE`, `NOTICE.md`, and the tested Windows results together. Make the corresponding source available to the same recipients as the setup EXE. Include dependency license texts and notices required for the versions linked or bundled in the release. The setup EXE installs the project license and notices alongside the launcher.

Build from a clean Git checkout. Record the full commit ID and SHA-256 of the setup EXE. Run these commands from the project root after the build.

```powershell
$commit = git rev-parse HEAD
git archive --format=zip --prefix=cnf-launcher/ --output="../cnf-launcher-source-$commit.zip" $commit
Get-FileHash -Algorithm SHA256 src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*-setup.exe
```

Check that the archive contains the build instructions, source, assets, configuration, lockfiles, license, and notices for that commit. Keep the game and runtime packages separate from the launcher installer and source archive.
