# OSUIT Class Scheduler — permanent development requirements

## Workflow and release safety
- Audit current default branch, versions, open changes and existing tests before editing. Never overwrite newer code or downgrade versions. Target v35 only if newer code does not supersede it.
- Fix existing defects before adding features; preserve working behavior and saved schedules. Use a separate development branch and pull request. Never merge or publish to the live site without explicit owner approval.
- Maintain GitHub-hosted and standalone HTML editions from the same source; rebuild with `python3 scripts/build-standalone.py <output.html>` and verify feature parity and offline operation.

## Functional requirements
- Automatically exclude Tadd Schowengerdt and all Tulsa classes from imported schedules, including pasted and Excel imports. Handle spelling/format variants carefully; report exclusions and preserve source data.
- Ask Schedule must accept free-form typed questions and contextual follow-ups without an API key. Use actual schedule data and deterministic local analysis; disclose unsupported requests and ask for clarification rather than inventing facts. Preserve Undo for edits.
- Repair the blue AI connection link. Include step-by-step optional API setup, connection testing, error guidance and offline fallback inside Ask Schedule. Never commit keys, expose secrets in exports or transmit faculty data without informed consent.
- Automatically optimize faculty workloads toward 15 hours using the established workload calculation. Respect qualifications, locked sections and scheduling constraints; explain infeasible targets and proposed changes.
- Carlos must not be assigned classes starting before 9:00 AM. Enforce this across imports, manual edits, AI actions and optimization; flag existing violations and offer valid resolutions.
- Detect instructor, classroom and student cohort conflicts using actual meeting days and overlapping times. Resolve automatically where feasible without introducing other conflicts; report unresolved cases and support review/Undo.
- Keep Excel import/export, drag-and-drop scheduling, tablet/touch compatibility and accessible, understandable workflows for faculty and administrators.

## Verification and acceptance
- Establish a baseline before changes. Run comprehensive automated unit, integration and browser regression tests, including import exclusions, workload calculations, Carlos restrictions, conflict resolution, free-form and follow-up Ask queries, API link/setup, Excel round-trip, drag/drop, touch layouts, saved data, Undo and standalone offline parity.
- Use fictional fixtures; do not commit real student data or credentials. Record actual test commands, results, failures and limitations. Never claim unrun tests passed.
- Pull requests must describe changes, version, test evidence, known limitations and rollback approach. No live deployment before owner approval.
