# AI Workflow Rules

## Approach

Build this project incrementally using a spec-driven workflow. The context files define what to build, how to build it and where progress stands. Read them at the start of every session, in this order: `project-overview.md`, `architecture.md`, `code-standards.md`, `ui-context.md`, `progress-tracker.md`, and `design-spec.md` for protocol and edge-case detail. Implement against these specs. Do not infer or invent behaviour from scratch.

The author must be able to explain every line to evaluators in a live walkthrough, so write small, readable changes and explain non-obvious choices.

## Scoping Rules

- Work on one unit from `progress-tracker.md` at a time.
- Prefer small, verifiable increments over large speculative changes.
- Do not combine unrelated system boundaries in a single step.
- Every unit ends with a test that proves it works.
- Order of priority is fixed: scoring correctness, ordered replay, auth and roles, predictions, chat, AI features, UI polish, optional extras. Never start an optional extra while a mandatory test fails.

## When to Split Work

Split an implementation step if it combines:

- Database schema changes and unrelated business logic
- More than one required endpoint group (for example predictions and chat)
- Server changes and a large UI change
- AI provider work and the realtime path
- Behaviour that is not clearly defined in the context files

If a change cannot be verified end to end quickly, the scope is too broad. Split it.

## Handling Missing Requirements

- Do not invent product behaviour not defined in the context files.
- Never guess the required API contract. Use the exact paths, fields and status codes from the problem statement.
- If a requirement is ambiguous, resolve it in the relevant context file before implementing.
- If a requirement is missing, add it as an open question in `progress-tracker.md` and continue with a different unit.
- If the specs conflict, `design-spec.md` wins until the author updates it.

## Protected Files

Do not modify the following unless explicitly instructed:

- Applied migrations in `apps/server/src/db/migrations/` (add a new migration instead)
- `design-spec.md` (the author edits it; propose changes in `progress-tracker.md`)
- Lockfiles by hand, and anything in `node_modules`
- Fixtures for scoring rules once the author has approved them
- The exact required API contract paths and response shapes

## Keeping Docs in Sync

Update the relevant context file whenever implementation changes:

- System architecture or boundaries: `architecture.md`
- Storage model decisions: `architecture.md`
- Code conventions or standards: `code-standards.md`
- Feature scope: `project-overview.md`
- Visual rules: `ui-context.md`
- Anything done, in progress, decided or blocked: `progress-tracker.md`

Also keep submission documents current: `README.md`, `ARCHITECTURE.md` and `AI_USAGE.md`.

## AI Usage Log

After each unit, append an entry to `docs/AI_USAGE.md` with: what the AI generated, what the author reviewed or changed by hand, which tests prove it, and anything the AI got wrong. Never claim a test passed unless it was run.

## Before Moving to the Next Unit

1. The current unit works end to end within its defined scope.
2. No invariant in `architecture.md` was violated.
3. New or changed behaviour has tests, and `npm test` passes.
4. `npm run build` and the type check pass.
5. `progress-tracker.md` reflects the completed work and any new open questions.
6. The work is committed with a clear message.
7. For anything deployed, the live link was checked after deployment.
