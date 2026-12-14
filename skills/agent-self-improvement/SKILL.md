---
name: agent-self-improvement
description: Turn an explicitly requested permanent agent-behavior rule into a minimal, well-placed instruction without conflicts or duplicates. Use when the user asks to make a behavior rule apply in future work.
---

# Improving agent instructions

## When to use

Use this skill when the user explicitly asks to establish or preserve a behavior rule for future work. Do not turn a one-time request or preference into a permanent rule. When a lasting correction follows an investigated agent error, first use `agent-self-reflection`.

This skill is for agent-behavior rules, not durable product or code knowledge; use `knowledge-extraction` for the latter.

If the user only reports an error and does not ask for its cause, do not begin a root-cause investigation or create a permanent rule without asking. A clear request to investigate the error is consent to use `agent-self-reflection`.

## Process

1. Determine the intended scope: all work, one project, a subdirectory, or a recurring workflow. Choose the narrowest canonical instruction file or skill that covers it.
2. Read the applicable higher-priority instructions, project instructions, related skills, and relevant conversation decisions. Check for conflicts and duplicates.
3. Preserve the user's confirmed meaning and scope. Do not record hypotheses, temporary directions, or unapproved suggestions as permanent rules.
4. If the scope or meaning is materially ambiguous, ask before editing. Never add a rule that conflicts with higher-priority instructions or tool constraints.
5. Make the smallest appropriate change. Put workflow details in a skill and, where needed, add only a short trigger and link in the applicable `AGENTS.md`.
6. Review the change for conflicts, duplicates, and broken references. Run checks appropriate to the repository and permitted by its instructions.

## Report

State where the rule was added, its scope, and how the change was checked. Do not claim the running agent has loaded an updated skill if a reload or restart is needed.
