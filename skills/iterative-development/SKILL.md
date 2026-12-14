---
name: iterative-development
description: Deliver coding, investigation, and experimentation through small, scoped, verifiable iterations. Use when implementing work, investigating behavior, or controlling task scope.
---

# Iterative development

Work in small steps that each produce one understandable result and increase confidence in the system.

## Start from the request

1. Use the user's request and decisions already made in the conversation. Do not require a separate planning ceremony or approval of a restatement when the request is clear.
2. Before asking a question, inspect relevant instructions, documentation, code, tests, and configuration. Resolve factual questions from available sources.
3. Ask only when an unanswered choice could materially change the result, scope, risk, or verification. Choose a safe default for minor uncertainties and state it.
4. Briefly describe the approach for substantial work, then proceed. Pause only for a consequential ambiguity, scope expansion, or decision that belongs to the user.

## Keep each iteration focused

Each iteration should have one primary topic, expected result, decision, risk, and verification method. Separate discovery, decisions, tests, implementation, and independent verification when they can stand alone.

Prefer one observable result and one independent patch per iteration. Split the work when it combines multiple behavior changes, independent decisions, components, or verification goals. Do not add adjacent refactors, frameworks, public contract changes, or unrelated fixes without a separate reason and authorization.

## Workflow

1. **Define the result.** State what will be true or known after this step and how that will be verified.
2. **Set boundaries.** Identify what is in scope and what will intentionally remain unchanged.
3. **Investigate.** Establish current behavior, relevant code and tests, constraints, unknowns, and risks before editing.
4. **Recheck the topic.** After discoveries and before editing, confirm the work still serves the requested result. If not, explain the scope change and ask before expanding.
5. **Make the minimum change.** Follow repository conventions and preserve unrelated user changes. Do not commit, push, merge, or alter public contracts unless requested.
6. **Verify the result.** Run the most relevant permitted checks. Do not claim a check proves behavior it does not exercise.
7. **Report clearly.** Name changed files and behavior, checks actually run, unverified risks, and intentionally excluded work.

## Human decisions

The user's clear request authorizes necessary work within its scope; do not add approval gates for routine implementation details. Ask before consequential choices that have no safe default, such as a breaking contract, data migration, security trade-off, or material scope expansion. Continue independent work while awaiting a decision when safe.
