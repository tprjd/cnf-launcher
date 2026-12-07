# Local Markdown issue tracker

- Keep one directory per feature under `.scratch/<feature>/`.
- Save the spec as `.scratch/<feature>/spec.md`.
- Save each issue as `.scratch/<feature>/issues/<NN>-<slug>.md`. Start at `01`.
- Record the triage label on a `Status:` line near the top of each issue.
- Append comments under `## Comments` at the end of the issue.

To publish a spec or issue, create its file at the applicable path above.
To fetch an issue, read its file or find its number in the feature directory.

## Wayfinder

- Store the map in `.scratch/<effort>/map.md`.
- Store each child ticket in `.scratch/<effort>/issues/<NN>-<slug>.md`.
- Record the ticket type on a `Type:` line. Use `research`, `prototype`, `grilling`, or `task`.
- List dependencies on a `Blocked by:` line. A ticket is unblocked when each dependency is `resolved`.
- Claim the first open, unblocked, unclaimed ticket by number. Set `Status: claimed` before work starts.
- To resolve a ticket, add `## Answer` and set `Status: resolved`. Add a summary and a link under Decisions-so-far in the map.
