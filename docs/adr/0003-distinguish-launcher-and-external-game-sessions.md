# Distinguish launcher-started and external game sessions

Show a game started with an original launch script as running. During either type of session, block another launch, profile changes, save restores, and runtime installation. Enable **Stop** only for a session started by CNF Launcher because the launcher owns that process tree.

Keep the launcher-started session and its log writer active when the player closes the window. If the player reopens the launcher before that session ends, reconnect the window to the same session and restore live logs and **Stop**.
