---
name: acme-triage
description: Triage a failing check into a root cause, a severity, and the next action.
whenToUse: A test, build, or review gate failed and the cause is not obvious.
---

# Triage

1. Reproduce the failure with the smallest command that shows it.
2. Separate the first failing assertion from later cascades.
3. Report `severity — root cause — next action`.
