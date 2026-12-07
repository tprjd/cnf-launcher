# Verify runtime packages and recover interrupted updates

Require a published SHA-256 checksum for every full CNF runtime package and update. Block installation if the checksum is missing or does not match. Keep enough of the prior runtime to recover it on the next startup after an interrupted update, then enable **Play** when recovery succeeds.

Protect existing settings, player profiles, saves, save snapshots, and shader cache from replacement by an update archive. Allow the CNF runtime to rebuild its shader cache when necessary.

Use a new or empty runtime folder for a full install. If the selected folder contains a valid CNF runtime installation, offer to use it. If the folder contains other files, ask the player to choose another folder.

Recheck for an active game session immediately before applying an update. If the launcher detects an external session while it applies the update, stop applying files and recover the prior runtime after the session ends. Keep **Play** disabled until recovery succeeds.
