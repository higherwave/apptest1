# Roadmap (ideas decided to keep, not built)

Things we have agreed are worth doing later. Nothing here is built; the README describes what is. Add an entry with the date and who decided it.

## Harmonic

### Checks strictness per team (2026-12-18)

Today a check never blocks: an upload always succeeds, errors and warnings are shown, and the only friction is a confirmation when a design with
errors (or never checked) goes to In review ("warn, never block", decided 2026-12-16). Heavily regulated teams may want the opposite, so
strictness should become a choice per team, with today's behaviour as the default.

Notes for whoever builds it:

- Check the version as part of the upload, and when the team is strict, refuse it or hold it when an error rule fails. The answer carries the findings so the person (or Claude, through the connector or `design-rules publish`) can fix the page and upload again.
- Open question: refuse (nothing is stored) or hold (the version is kept with its picture and findings, marked as having errors, and cannot go to review). Holding keeps the evidence.
- Only error rules (the accessibility rules) would block. Warnings, the personal-data scan and the consistency rules keep flagging without stopping anything.
- The Rules page must say which mode the team is in; its current line, "A rule flags a page; it never stops a release", is true only for the default.
- Shared with the handoff and production approvals, which already have their own gates (`handoffRule`, `production_required`).

### Built-in parts with no default gaps (2026-12-18, direction)

Every built-in slot, component, pattern and prototype should be pre-vetted best practice, so a designer can choose any of them with confidence.
That is Harmonic's main value: best-practice governance. A "gap" in a design system's slot mapping (what that system cannot yet do for the slot) is
therefore work to close upstream in the rules package, not a report to show designers. A possible later view for owners: the gaps still open, by slot and system.
