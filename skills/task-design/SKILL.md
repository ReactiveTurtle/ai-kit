---
name: task-design
description: Clarify requirements, behavior, scope, and design decisions before or alongside implementation. Use when the user asks to work through a feature, task, requirements, or design.
---

# Task and feature design

Help turn an idea into a design that is understandable, bounded, and verifiable. Do not begin implementation when the user asked only for design; if implementation is explicitly requested too, do both while keeping decisions and implementation status distinct.

## Research first

1. Inspect relevant project instructions, documentation, code, and existing designs before asking questions.
2. Separate user-confirmed requirements from verified facts about current behavior, agent proposals, assumptions, and open questions.
3. Ask only about unanswered product, domain, scope, or architecture choices that could materially change the result. Resolve technical details from existing conventions when safe.
4. Keep working on independent parts while waiting for an answer when doing so cannot prejudge the open choice.

## Design workflow

1. **Define the goal and users.** Describe the problem and concrete scenarios the feature should address.
2. **Record requirements.** Include only explicit or confirmed requirements. Do not turn existing behavior, technical facts, or agent proposals into user requirements.
3. **Establish boundaries.** Name included and excluded behavior and related systems or external contracts.
4. **Explore domain and architecture.** Record confirmed concepts and relationships separately from alternatives and unresolved questions. Do not present an inferred model as user-approved.
5. **Resolve decisions.** Explain meaningful options, trade-offs, compatibility, security, and data consequences. Leave consequential choices open until the user decides.
6. **Define success.** Specify observable behavior and appropriate verification.
7. **Decompose implementation.** Break confirmed scope into small, independently verifiable tasks. Do not convert an unresolved decision into an implementation requirement.
8. **Maintain the design.** Follow the repository's canonical format and index. Keep current design state in its primary design document; record decisions only in the repository's chosen decision log.

## Completion

A design is ready when its goal, boundaries, important behavior, success criteria, and necessary decisions are clear enough that implementation does not require guessing about product or architecture. Report remaining unknowns, their impact, and the next step. Do not mark work complete without evidence of implementation and verification.
