# Prime Agent compatibility review

This log records behavior adapted from [PrimeIntellect-ai/prime-agent](https://github.com/PrimeIntellect-ai/prime-agent). The last complete historical audit in [upstream-baseline.json](upstream-baseline.json) and the automated comparison point in [upstream-prime.rev](../.github/upstream-prime.rev) serve different purposes. The automation compares selected runtime paths against the latter. It leaves the historical audit date intact.

## 2026-12-08

The update window runs from `aacf04b4678fd02cf46b69ab0bdcbc5d29baab45` to `975d70dd7352e0e4748c33faee85405e6c16ac4f`. The two histories diverged at `bb3ac37fb7d6d4b59040b84d3c1222d7b406ecf2`. GitHub reports 1,001 commits ahead and 18 behind. This pass reviewed the changed-path inventory and selected behavior contracts. [Compare the endpoint trees](https://github.com/PrimeIntellect-ai/prime-agent/compare/aacf04b4678fd02cf46b69ab0bdcbc5d29baab45...975d70dd7352e0e4748c33faee85405e6c16ac4f)

| Change | Decision | DSH behavior |
| --- | --- | --- |
| Explicit RLM turn completion | Adapt | `tools.end_turn({})` sets DSH's conclusion flag on the successful cell. DSH records the result and ends the turn. |
| Multi-agent fan-in | Adapt | `agents.wait` uses DSH's inbox wait. `agents.spawn_many` preflights a bounded batch and delegates each admission through DSH's pipeline. `agents.collect` selects direct children and waits for their lifecycle events with a first-settlement option. |
| Tree board | Adapt | The six `tools.board_*` operations use the exact live caller and DSH's tree root. The file has bounded posts, leases and votes, with keyed updates receiving a fresh sequence. The tool API uses smaller caps and omits optional Python metadata. |
| Refinement JSON control characters | Adapt | Parse strict JSON first, then recover literal controls inside otherwise valid quoted strings. The proposal, policy, revision and transaction validations still apply. |
| Refinement state freshness and static prompt | Adopt existing behavior | DSH reads the latest atomic file for dynamic learning context. Its static policy stays in the system prompt. |
| Independent review gate and automatic refinement | Adapt | Opt-in turn and compaction triggers send a read-only review request. Approval runs the bounded planner and permits create/update of local memory. The existing explicit entries keep their own admission. |
| Full tool-capable refine child | Defer | The DSH adaptation runs its reviewer and planner through the session's no-tools LLM route. |
| Goal continuation, heartbeat, schedules, working directory, MCP, compaction and Session events | Adapt where DSH already owns the behavior | Retain host scheduling and permission gates. Keep the history-window recovery model rather than importing Python heap snapshots or Rust trace-ledger formats. |
| Rust/daemon migration, Python execution and transport, TUI, provider routing, installer and release packaging | Out of scope | These belong to the host or original application. |

[Turn completion](https://github.com/PrimeIntellect-ai/prime-agent/commit/74591cddef28d11249c3171112114fc4755375d7) · [Fan-in](https://github.com/PrimeIntellect-ai/prime-agent/commit/b855ead4d3c7083a39670b46c63bb6713446d97e) · [Board](https://github.com/PrimeIntellect-ai/prime-agent/commit/dec12c62d48f5d5c9251fd69ff3e026b73a64c81) · [Refinement parser](https://github.com/PrimeIntellect-ai/prime-agent/commit/553954e685d83df2bbb4a81075b7bd6e87302bcd)

The packaged Prime preset was compared with the standard preset from `@deepseek-ai/dsh-web-app@0.2.2-rc.5`. Prime continues to use its scoped REPL and persistent terminal, a history window, and the official subagent controller. The new tools register in that scope and share the existing host services. The comparison point covers the tracked upstream runtime paths; it does not certify the full 1,001-commit window.

The fan-in port returns each successful activation after a later admission fails. Result collection can recover a DSH settlement notice after a restart. The automatic gate follows the historical interval and compaction contract with an opt-in default and local-memory scope. [Fan-in](https://github.com/PrimeIntellect-ai/prime-agent/commit/b855ead4d3c7083a39670b46c63bb6713446d97e) · [Historical automatic reviewer](https://github.com/PrimeIntellect-ai/prime-agent/blob/aacf04b4678fd02cf46b69ab0bdcbc5d29baab45/packages/coding-agent/src/core/refinement/refinement.ts) · [Current refinement setting](https://github.com/PrimeIntellect-ai/prime-agent/blob/975d70dd7352e0e4748c33faee85405e6c16ac4f/crates/pa-core/src/session_engine/refinement_gate.rs)

## 2026-12-11 — tracked-path review `f357580d453fe3fcf26fbd6b8470fd1b8e626358`

This reviews the supplied tracked-path diff only, not a complete upstream baseline audit.

| Change area | Decision | DSH boundary |
| --- | --- | --- |
| Session/tree ownership, delegated tool authorization and cancellation, and bounded board storage | Adopt existing DSH behavior | Keep the live calling Agent, DSH delegation pipeline and abort signal authoritative. The existing board is rooted by the DSH Agent tree and caps its file, posts, claims, proposals and voters. |
| Delegation effort inheritance and spawn override | Defer | The change requires an effort field in DSH's delegation schema and a compatible child model/prompt contract. Do not send unsupported options or create a parallel model-setting path. |
| Board @mention wakeups, no-session ephemeral board paths, post hooks and batched snapshots | Defer | These alter board and child lifecycle behavior beyond the current tool/store seam. A port needs a separately reviewed DSH-owned wakeup and tree-path contract with bounded fan-out and cancellation. |
| Inbox quotas, detached-completion notifications, orphan reaping, Windows process identity/job handling, and refinement error persistence | Defer | These belong to upstream kernel, daemon, process, or Session lifecycle ownership; this package must not add parallel host persistence or process-management machinery. |
| MCP authentication refresh changes | Defer | DSH's installed MCP client owns server authentication and refresh behavior; this package does not implement a second MCP client. |

No code change is ported from this candidate. Its DSH-compatible ownership, authorization, cancellation, tree isolation and bounded board behavior already exist; the remaining changes either require host-owned DSH seams or expand public behavior beyond the reviewed scope. No regression test is needed because no code changed.

## 2026-12-10 — tracked-path review `a6a353db964a32b5ea2d18607d3608c334c0db01`

This is a review of the supplied tracked-path diff only, not a complete upstream baseline audit.

| Change area | Decision | DSH boundary |
| --- | --- | --- |
| Session identity, direct-child admission and settlement, tool authorization, cancellation, and tree-scoped board ownership | Adopt existing DSH behavior | Keep `exec.agent`, DSH's direct-child catalog/events, `ToolExecutionPipeline`, abort signals, and the board's owning Agent tree as the authority. |
| The TypeScript `subagent_spawn_many` and `subagent_collect` composition | Adapt existing behavior | These tools already preflight bounded batches, admit children through DSH, and collect direct-child lifecycle results from DSH events and inbox notices. Do not duplicate the upstream supervisor or its Session lifecycle. |
| Daemonless Python cell timeouts/background notices, inbox delivery markers, provider-retry outcome persistence, model-usage accounting, telemetry environment handling, and image-model retry routing | Defer | These changes alter the upstream Rust kernel, provider, Session persistence, or daemon worker. DSH owns the corresponding execution and policy seams; this package must not add parallel Session, billing, telemetry, or retry machinery. |
| Child usage/tool telemetry, board-contribution fields on collect results, worker-ID rebinding, and stable refinement-child hooks | Defer | The upstream fields depend on its worker summaries and supervisor registry. DSH's public child catalog and settlement events do not expose the same live usage or worker-rebind contract. Adding partial fields would expand the visible collect API without equivalent data guarantees; board attribution likewise needs a separately reviewed bounded output contract. |
| Python `BashSnapshot` delegation and Factory `foreach` output capture | Defer | These belong to the upstream Python runtime and Factory executor. This project uses DSH's Terminal and its own TypeScript Realm; importing Python execution or replacing either executor is outside the compatibility seam. |

No code change is ported from this candidate: its runtime changes either modify host-owned behavior or require a broader public contract than the existing DSH seams provide. The existing DSH composition already supplies the compatible ownership, permission, cancellation, bounded admission, and tree isolation behavior. No regression test is needed because no code changed.

## 2026-12-25 — tracked-path review `1e2bfc6b204c0e788a5d029886ce68ce9935b8fa`

This is a review of the supplied tracked-path diff only, not a complete upstream baseline audit.

| Change area | Decision | DSH boundary |
| --- | --- | --- |
| Session and tree ownership, tool authorization, cancellation, Realm routing and bounded board state | Adopt existing DSH behavior | The trusted `exec.agent` context, DSH direct-child catalog and events, `ToolExecutionPipeline`, abort signals, Agent-tree board root, and existing 1 MB board caps already provide the compatible isolation and refusal behavior. |
| Board file cleanup and batched snapshot internals | Adapt existing behavior where applicable | DSH keeps a session-tree-owned one-file board with file locking and whole-document byte bounds. Upstream-only ephemeral cleanup and Rust snapshot APIs are implementation details, not public seams. |
| Python skill loading, managed Python paths, readiness probes and interrupt implementation | Defer | These changes belong to the upstream Python runtime and kernel bootstrap. DSH uses a persistent TypeScript Realm and DSH Worker/Host cancellation; copying Python loading or process interruption would replace the executor and add a parallel runtime. |
| Inbox keying, journal compaction, detached bash and heartbeat notices, and provider or model-usage changes | Defer | DSH and the host own inbox delivery, Session persistence, Jobs, provider retries, usage accounting and detached completion lifecycle. These changes require broader DSH-owned lifecycle work rather than an adapter-only port. |
| State restore, compaction, Factory foreach, MCP session/auth and media routing | Defer | These alter upstream Session restoration, compaction, executor, MCP and provider behavior. DSH's context manager, official Terminal/Jobs/MCP, provider routing and Session surfaces remain authoritative; partial ports would create competing semantics or public fields. |
| Ledger, roster, orphan reaping and Windows process identity/job handling | Defer | These are upstream daemon and OS process lifecycle mechanisms. DSH owns worker leases, Jobs and process teardown and must not add parallel daemon registries or process-management policy. |

No code change is ported from this candidate. The diff does not identify a missing DSH-compatible behavior in `src/**/*.ts`, `tests/**/*.ts`, README or architecture documentation; it contains upstream kernel, daemon, Python-runtime and provider implementation changes, while the corresponding DSH-owned behavior and boundaries already exist or require a separately reviewed host seam. No regression test is needed because no code changed.
