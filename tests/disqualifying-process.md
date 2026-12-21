# Disqualifying Process — Feedback-Loop Spec

## Ultimate Goal
Show both root questions on the `About` page, each answered with a falsification opener (*"I flipped this question: how do I know it's wrong as soon as possible?"*), a concise visual breakdown for non-technical readers, and a direct link to the real upstream-to-downstream disqualifier checks (with no fake/hand-edited numbers).

## Root Questions (Circuit Anchors)
1. How do I know the tracker always tells the truth about cost/tokens for any given trace?
2. How do I know it breaks down token/cost anatomy accurately for any given trace?

Every phase must feed back to these two questions. If a task does not falsify a read error, a math error, or a trust/provenance gap, cut it.

## Minimal Viable Checklist (What Must Be True)
- [ ] **No self-grading illusions:** Internal sum checks alone do not mark a trace `Verified`; missing calls, duplicates, or schema drift must downgrade status.
- [ ] **Falsifiable rules only:** Every test/disqualifier must name the exact failure mode it kills (duplicate ID, non-integer/negative, unknown token field, sum mismatch, orphan record).
- [ ] **No over-engineering:** Property/fuzzing generators stay in dev/CI tests; runtime checks stay deterministic and `<1 ms` per trace.
- [ ] **Honest 3-state output:** Every trace/turn/component resolves to `Verified`, `Partial`, or `Disqualified`—never silently coerced.
- [ ] **External anchor scoped:** Raw JSONL line/usage provenance is surfaced per trace; CI fixture parity against an external reference (e.g., `ccusage` / CLI output) is documented with its limits.
- [ ] **Single-source proof:** The `About` page example and the per-trace accuracy modal read from the same disqualifier output (no hand-faked numbers).
- [] Clear on distinctions and seperate testing process (as needed) between claude code vs chat gpt.

## Phases & Todo List (Upstream → Downstream)

### Phase 1: Frozen Fixtures & Read Disqualifiers
- [ ] Freeze 3–4 real local fixtures (1-turn, heavy tool loop, resumed/forked, streaming duplicates) under `tests/disqualifying-process/fixtures/`.
- [ ] Implement read disqualifiers per record/call: integer `>= 0` check, duplicate ID check, unknown token-field drift check, orphan/unmatched usage tagging.
- [ ] Add CI property/invariant tests (dev-only) against parser + disqualifiers; delete any test that fails to catch a planted bug.

### Phase 2: Calculation Disqualifiers & External Anchor
- [ ] Implement partition + conservation checks (`call → turn → conversation → day → summary`) and non-overlap checks for cached/reasoning buckets.
- [ ] Compute deterministic `Verified | Partial | Disqualified` status + failing rule list on every trace/turn/component.
- [ ] Run one-time/CI fixture reconciliation against an external reference (`ccusage` / CLI) and record exact diffs or known exclusions.

### Phase 3: Per-Trace Proof Modal & About Page
- [ ] Add the vertically scrollable `Calculation Accuracy Test` modal per trace showing: status, failing/passing checks, raw JSONL line numbers, unedited `usage` snippets, and bucket sums.
- [ ] Update the vertically scrollable `About` page with the 3-stage funnel diagram, one real trace example, and explicit `Partial`/`Disqualified` honesty rules.
- [ ] Re-verify both root questions end-to-end with one passing fixture and one intentionally corrupted fixture.

## GPT Astra Medium Instructions
Organize and tighten this into an execution-ready task list with terse pass/fail verification commands per item. Prune redundant or low-signal checks; keep total tasks ≤ 10.

## Execution Proposal (if no cheaper alternative found)
Read the disqualifying-process context and output ONLY a 3-PR plan (max 9 tasks total) in upstream-to-downstream order:
- PR 1: Frozen fixtures + Read disqualifiers (integer >= 0, dedup IDs, unknown keys, orphan tags) + dev property tests.
- PR 2: Partition/conservation checks + 3-state status + CI fixture reconciliation against an external reference (document limits).
- PR 3: Per-trace Calculation Accuracy Test modal (raw line/usage provenance) + About page summary wired to same output.

Rules:
- Route mechanical edits/tests to the cheapest CLI model; reserve Astra Medium for plan/edge-case review.
- Every task must include:
  - [ ] Done (code/tests passing)
  - [ ] Human verified (direct link/path + exact 1-line check)


