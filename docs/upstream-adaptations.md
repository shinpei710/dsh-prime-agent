# Prime Agent compatibility review

This log records behavior adapted from [PrimeIntellect-ai/prime-agent](https://github.com/PrimeIntellect-ai/prime-agent). The last complete historical audit in [upstream-baseline.json](upstream-baseline.json) and the automated comparison point in [upstream-prime.rev](../.github/upstream-prime.rev) serve different purposes. The automation compares selected runtime paths against the latter. It leaves the historical audit date intact.

## 2026-12-08

The update window runs from `aacf04b4678fd02cf46b69ab0bdcbc5d29baab45` to `975d70dd7352e0e4748c33faee85405e6c16ac4f`. The two histories diverged at `bb3ac37fb7d6d4b59040b84d3c1222d7b406ecf2`. GitHub reports 1,001 commits ahead and 18 behind. This pass reviewed the changed-path inventory and selected behavior contracts. [Compare the endpoint trees](https://github.com/PrimeIntellect-ai/prime-agent/compare/aacf04b4678fd02cf46b69ab0bdcbc5d29baab45...975d70dd7352e0e4748c33faee85405e6c16ac4f)

| Change | Decision | DSH behavior |
| --- | --- | --- |
| Explicit RLM turn completion | Adapt | `tools.end_turn({})` sets DSH's conclusion flag on the successful cell. DSH records the result and ends the turn. |
| Multi-agent fan-in | Adapt / defer | `agents.wait` uses DSH's inbox wait, including user steering and completion notices. Upstream's target-specific `collect(wait_any)` and batched `spawn_many` are deferred. They require separate settlement and admission semantics. |
| Tree board | Adapt | The six `tools.board_*` operations use the exact live caller and DSH's tree root. The file has bounded posts, leases and votes, with keyed updates receiving a fresh sequence. The tool API uses smaller caps and omits optional Python metadata. |
| Refinement JSON control characters | Adapt | Parse strict JSON first, then recover literal controls inside otherwise valid quoted strings. The proposal, policy, revision and transaction validations still apply. |
| Refinement state freshness and static prompt | Adopt existing behavior | DSH reads the latest atomic file for dynamic learning context. Its static policy stays in the system prompt. |
| Full refine child, independent review gate and automatic review | Defer | The existing bounded planner has its own model route and explicit entry points. A tool-capable refine child and an automatic gate need a separate lifecycle and policy review. |
| Goal continuation, heartbeat, schedules, working directory, MCP, compaction and Session events | Adapt where DSH already owns the behavior | Retain host scheduling and permission gates. Keep the history-window recovery model rather than importing Python heap snapshots or Rust trace-ledger formats. |
| Rust/daemon migration, Python execution and transport, TUI, provider routing, installer and release packaging | Out of scope | These belong to the host or original application. |

[Turn completion](https://github.com/PrimeIntellect-ai/prime-agent/commit/74591cddef28d11249c3171112114fc4755375d7) · [Fan-in](https://github.com/PrimeIntellect-ai/prime-agent/commit/b855ead4d3c7083a39670b46c63bb6713446d97e) · [Board](https://github.com/PrimeIntellect-ai/prime-agent/commit/dec12c62d48f5d5c9251fd69ff3e026b73a64c81) · [Refinement parser](https://github.com/PrimeIntellect-ai/prime-agent/commit/553954e685d83df2bbb4a81075b7bd6e87302bcd)

The packaged Prime preset was compared with the standard preset from `@deepseek-ai/dsh-web-app@0.2.2-rc.5`. Prime continues to use its scoped REPL and persistent terminal, a history window, and the official subagent controller. The new tools register in that scope and share the existing host services. The comparison point covers the tracked upstream runtime paths; it does not certify the full 1,001-commit window.
