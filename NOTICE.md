# Notices

CNF Launcher is licensed under GPL-3.0-or-later. See [LICENSE](LICENSE).

The desktop screen shell, styles, and default launch command adapt [CNF Launcher by dexifried and contributors](https://github.com/dexifried/cnf-launcher/tree/e1d745e6b5a9b01e06fd385114bfa1d01fd4cf9a). Its frontend derives from [Mandy (Leonida) by ProjectLeonida and contributors](https://github.com/ProjectLeonida/mandy). Both sources are licensed under GPL-3.0-or-later.

The source includes a launcher icon and CSS background made for this rewrite. Builds that use only the source archive use the CSS background. A local build can include a separate Play background supplied at build time. See [Windows installer and desktop preview](CONTRIBUTING.md#windows-installer-and-desktop-preview).

The Play screen title is a fixed image set in Pricedown Black by Typodermic Fonts. The [Typodermic Desktop License](https://typodermicfonts.com/license/) covers this finished artwork. The installer contains only the rendered lettering.

## Distributing a Windows build

Keep the setup EXE, the corresponding source, `LICENSE`, `NOTICE.md`, and the tested Windows results together. Make the corresponding source available to the same recipients as the setup EXE. Include dependency license texts and notices required for the versions linked or bundled in the release. The setup EXE installs the project license and notices alongside the launcher.

Build from a clean Git checkout. Record the full commit ID and SHA-256 of the setup EXE. Run these commands from the project root after the build.

```powershell
$commit = git rev-parse HEAD
git archive --format=zip --prefix=cnf-launcher/ --output="../cnf-launcher-source-$commit.zip" $commit
Get-FileHash -Algorithm SHA256 src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*-setup.exe
```

Check that the archive contains the build instructions, source, assets, configuration, lockfiles, license, and notices for that commit. Keep the game and runtime packages separate from the launcher installer and source archive.

## Instrument Sans Medium

The Settings and Profiles section headings use [Instrument Sans Medium](https://github.com/Instrument/instrument-sans/tree/7fa22308a3d0c94ee2b3cd537a1196b65db34a3e), designed by Rodrigo Fuenzalida with direction from Jordan Egstad. The launcher includes the original WOFF2 font under the following license.

~~~text
Copyright 2022 The Instrument Sans Project Authors (https://github.com/Instrument/instrument-sans)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
https://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
~~~
