---
name: agent-self-reflection
description: Investigate an agent error using evidence, identify its root cause, and propose a verifiable prevention. Use when the user explicitly asks why an agent failed, requests an investigation, or asks for self-reflection.
---

# Agent self-reflection

## When to use

Use this skill when the user explicitly asks why an agent made an error, requests an investigation, or asks for self-reflection. If the user only reports an error without asking for analysis, ask whether they want a root-cause investigation before starting one. If they decline, perform only the requested correction.

## Process

1. Reconstruct the specific incident from the conversation, tool calls and results, relevant files, and available checks. Do not replace investigation with a guess or a paraphrase.
2. Check the instructions and constraints that applied: higher-priority instructions, applicable `AGENTS.md` files, relevant skills, and decisions in the conversation. Determine whether a rule was missed, misread, conflicting, absent, or not followed, and whether execution or verification failed.
3. Describe the concrete action or omission that led to the observed result. Separate confirmed causes from hypotheses and state what evidence supports each conclusion.
4. Classify the cause. Categories can include failure to follow an existing rule, conflicting instructions, an unavailable or unused skill, an instruction gap or ambiguity, and an execution or verification failure. More than one may apply.
5. Propose a prevention that matches the confirmed cause: correct the current action, clarify an existing instruction, or propose a lasting instruction change. Do not broaden the correction without evidence.
6. Do not claim behavior will change permanently unless the relevant instruction has actually been updated. If the user requests a lasting change, use `agent-self-improvement`.

## Response

Briefly report:

- **Confirmed cause** and supporting evidence.
- **Hypotheses or unknowns**, with a way to verify them.
- **Cause category**.
- **Prevention** and whether it requires an instruction change.

If the available evidence is insufficient, say so plainly. Do not invent a cause.
