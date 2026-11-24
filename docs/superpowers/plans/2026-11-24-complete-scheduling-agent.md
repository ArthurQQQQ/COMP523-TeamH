# Complete scheduling Agent implementation

The implementation extends the existing workbench from team main `f09d746` and workbench `dbde985`. Arthur authorized planning and execution on November 24.

## Outcome and scope

Administrators can identify a course by term and Class Number, investigate the actual dates and sources of conflicts, maintain instructor preferences and room information, compare allocation policies, and ask the assistant to search and explain the resulting evidence.

The initial policy prioritizes the number of assigned courses, then balanced preference satisfaction, continuity and capacity fit. A continuity policy offers an explicit alternative. An instructor with no recorded preferences receives neutral treatment. Faculty seniority is not inferred from names or historic assignments. Departmental priorities are expressed through recorded preferences and the selected policy.

## Implementation sequence

- [x] Preserve source identity and exact exported meeting dates in the database and importer. Migrate legacy data conservatively, retaining original external IDs. Store Class Number as text scoped to term, preserve combined-section aliases, reject ambiguous imports rather than overwrite unrelated sections.
- [x] Compare actual meeting dates throughout conflict detection and mirror reconciliation. Provide a source investigation with room/time/date evidence, possible duplicate and inconsistent-source cases.
- [x] Add instructor preference and assignment history records, with administrator editing and a provenance note. Add room feature and location metadata. Existing inventory remains usable with unknown metadata.
- [x] Extend semester CSV with optional term, classNumber, instructorId, preferred room and required room features. Keep existing CSVs working. Filter room eligibility and teacher clashes before optimizing. Use bounded deterministic search and disclose whether optimality was established or a search limit was reached.
- [x] Expose course search, conflict investigation and room statistics as authenticated assistant actions. Tools mode provides explicit controls and natural language search. Model mode retains the bounded provider/tool contract and server-derived evidence.
- [x] Display proposals, alternatives, instructor satisfaction and policy differences, with CSV/JSON export. Preserve current draft and source-coverage safeguards.
- [x] Verify migrations on the isolated demo database, identity reimports/moves, exact dates and exceptions, duplicate-source handling, teacher conflicts, fairness/continuity, category/features, unknown instructor history, request limits and UI flows.
- [x] Run type generation, TypeScript, lint, unit tests, build and relevant Chromium flows. Update setup/handoff documentation and produce a reviewable local source archive.

## Database and source contracts

Course identity uses an internal ID plus term and optional Class Number. Source aliases preserve the original system and record identifier. Exact exported dates remain attached to meetings; a legacy weekly pattern is explicitly treated as a pattern. History and preferences have separate records, so an imported booking does not become an inferred preference.

## External dependencies

Real 25Live querying depends on the school's approved authentication, endpoint and room scope. The application continues to identify export snapshots and unknown coverage. Live model use needs the previously specified OpenRouter model and spending authorization. Customer policy acceptance, shared-repository integration and production deployment require their actual owners and remain distinct release tasks.
