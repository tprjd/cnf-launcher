## Agent skills

### Issue tracker

Track specs and issues in `.scratch/`. See [the issue tracker guide](docs/agents/issue-tracker.md).

### Triage labels

Use the five default triage labels. See [the label reference](docs/agents/triage-labels.md).

### Domain docs

Use one project glossary and one directory for architecture decisions. See [the domain docs guide](docs/agents/domain.md).

## Agent orchestration

- Select the model and reasoning effort based on the judgment required. Default to Sol Medium for well-specified implementation and Sol Low for mechanical work that is easy to verify.
- Prefer Astra for design judgment, complex decisions, and ambiguous requirements. Default to Astra High for open-ended redesigns. Adjust effort based on ambiguity, interacting constraints, and the cost of rework. If a task warrants a higher supported effort, use it from the start.
- Proactively delegate independent tasks when this improves quality, parallelism, or context isolation. Prefer independent subagents for competing design concepts, codebase exploration, and reviews. Keep tightly coupled decisions and synthesis with the orchestrator.
- Explicitly select the model and reasoning effort for each new subagent. Reuse subagents only when their context and capabilities suit the new task. Avoid unnecessary delegation for trivial tasks.
- If an agent repeats a failed approach or misses a key requirement, escalate promptly to a stronger model, higher reasoning effort, or both. Carry forward relevant findings.
- Use Superpowers for applicable planning, delegation, implementation, debugging, review, and verification workflows. Scale the process to the task's complexity. Project-specific instructions take precedence over generic skill procedures. Avoid redundant planning, reviews, and approval steps.

## Development practices

Use ASD-STE100 Simplified Technical English when explaining technical topics.

Follow the language tools, coding rules, and dependency policy in [CONTRIBUTING.md](CONTRIBUTING.md). Give each state value one owner. Use the [glossary](GLOSSARY.md) for domain terms.

## Testing and validation

Test changed behavior through the interface its caller uses. Run the smallest check that covers the risk. Add a test when the existing checks miss a specific risk. Report the checks that ran and what they exercised.
