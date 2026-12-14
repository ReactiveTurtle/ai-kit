---
name: knowledge-extraction
description: Extract verified, durable knowledge from completed work and propose where to document it. Use only when the user explicitly asks to extract knowledge, capture findings, or identify what should be documented.
---

# Knowledge extraction

Find durable knowledge from the selected work that will help future users or agents. Do not merely summarize the task or diff; formulate standalone guidance that makes sense without the original conversation.

## Scope and evidence

Use this skill only on an explicit request. Determine the work being analyzed from the conversation, changed files, checks, and related artifacts. Ask about boundaries only when they cannot be reliably determined.

A candidate must be supported by code, tests, logs, documentation, or an explicit user decision; remain useful beyond the current task; remain valid after the change; and not duplicate existing documentation. Prefer non-obvious invariants, architectural boundaries, important compatibility constraints, proven procedures, or knowledge that prevents a likely future mistake.

Do not propose recording hypotheses, temporary workarounds without a lifecycle, secrets, personal data, facts obvious from a small code fragment, generic advice, or information already documented.

## Process

1. Separate verified facts and accepted decisions from interpretations, hypotheses, and temporary details.
2. Read the documentation index or equivalent navigation guide, then inspect only relevant canonical documents. Identify duplicates and the best location for each candidate.
3. Rank no more than five candidates by likely future value. For each, provide:
   - a concise title;
   - the standalone knowledge to record;
   - why it will help in a future scenario;
   - the evidence supporting it;
   - the recommended documentation location;
   - a proposed wording.
4. Ask which candidates the user wants recorded, revised, or skipped. Do not change documentation before the user selects them, unless the user already explicitly requested direct documentation changes.
5. After selection, update only the chosen canonical location, preserve the repository's style, update its documentation index if needed, and run permitted checks.

If no candidate meets the criteria, say so. Do not create documentation just to produce a change.
