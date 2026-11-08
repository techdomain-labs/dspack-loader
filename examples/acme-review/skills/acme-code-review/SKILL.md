---
name: acme-code-review
description: Review a diff or files for defects, missing tests, and project-convention violations.
whenToUse: The user asks for a code review, or a change must be checked before merging.
metadata:
  owner: acme
---

# Code review

1. Read the diff and the surrounding source files.
2. Check assertions, edge cases, and project conventions.
3. Report each finding as `file:line — problem — fix`.
