---
name: visual-verification
description: Verify UI or rendered output from actual screenshots, preserve the intended viewport, and report visual findings only when supported by evidence. Use for visual QA, layout changes, rendered scenes, or screenshot-based comparisons.
---

# Visual verification

Verify what the application actually renders. Source inspection, compilation, and a process that stays alive do not prove that the visual result is correct.

## Before capture

1. Identify the exact route, screen, scene, component, or state affected. Inspect its implementation and existing capture or preview path.
2. Use an explicitly permitted, already available runtime and target environment. Do not start services, change data, authenticate against a remote system, or run a side-effecting scenario without the required authorization.
3. Preserve the user's intended viewport, display mode, and visual reference. Do not change the viewport to hide a layout problem. Use the actual target display mode when typography, responsive behavior, or overlays depend on it.
4. Make inputs deterministic where practical. Do not change normal application behavior solely to make a capture easier.
5. Capture the actual rendered application output. Keep screenshots in a temporary or build-output location unless the user asks to add them to source control. Avoid overwriting user files.

## Inspect and iterate

1. Open and inspect the captured image. Check the requested behavior and relevant framing, alignment, spacing, clipping, contrast, hierarchy, overlays, and edge states.
2. For text or dense controls, inspect at native-pixel detail and verify long values, boundary lines, and panel bounds—not only an enlarged overview.
3. Compare against supplied references and explicit acceptance criteria. Do not invent visual requirements that are not established by the request or existing design.
4. If a capture cannot be made or read, state exactly what remains unverified. A preview or isolated component does not prove the full application scene.
5. Fix supported visual defects and recapture. Do not treat generated images or mockups as evidence of actual runtime behavior.

## Report

State the target and runtime, capture mode or viewport, the visual evidence inspected, findings, and any unverified dimensions or scenarios. Do not claim a visual check passed if the actual rendered result was not inspected.
