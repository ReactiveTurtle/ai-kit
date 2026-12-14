---
name: code-review-workflow
description: Investigate code review feedback as focused items, distinguish verified facts from assumptions, and make only agreed minimal changes. Use when discussing or addressing review comments on a change.
---

# Code review workflow

Treat each review comment or tightly related concern as a focused review item. The goal is to understand the concern, preserve scope, choose a solution deliberately, and verify the resulting change.

## Review one item at a time

1. Identify the source comment, affected code, expected behavior, and relevant discussion. If the change request is ambiguous, establish its meaning before editing.
2. Inspect current code, tests, documentation, and the latest diff. Separate verified facts, conclusions, and unknowns.
3. Decide whether the comment is still applicable and whether it can be resolved independently of adjacent concerns. Keep unrelated discoveries separate.
4. If multiple solutions have meaningful trade-offs, present up to three options with risks and verification. Do not choose for the user unless their request already selects one.
5. Make only the agreed, minimal change. Do not expand into adjacent refactoring, publish a review response, approve or resolve a thread, commit, or push unless explicitly requested.
6. Run targeted permitted checks and report what changed, what was verified, and what remains unchecked.

## Continue or split

Keep the item focused on one concern, decision, patch, and primary verification. Split it when the discussion reveals an independent behavior, risk, contract, or patch. A useful test is: can the original comment be resolved without solving the new issue? If yes, keep the new issue separate.

Do not claim a review thread is resolved or a remote change is published unless that action actually occurred.
