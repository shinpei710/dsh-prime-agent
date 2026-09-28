/**
 * Host runtime row for Prime: the plugin body behind `dsh-prime-agent/runtime`.
 *
 * The bundle patch mounts it beside the official `ptc-runtime` row. It watches
 * its owning parent and mounts the trusted `primeRealmRuntime` service. The
 * official `ctx.ptcRuntime` remains available to non-Prime sessions.
 * @module dsh-prime-agent/runtime
 */
import z from '@deepseek-ai/schemastery';
import { PrimeRealmRuntime } from './realm/runtime.js';
import { watchHostParent } from './realm/host-parent.js';
import { DEFAULT_COMPLETION_RETENTION_LIMITS } from './realm/protocol.js';
export const name = 'prime-code-runtime';
/** Direct host owner captured before plugin startup can cross an asynchronous reparenting window. */
const HOST_PARENT_PID = process.ppid;
/**
 * Official per-run defaults that Prime preserves when deployment config leaves
 * the shared execution and output fields blank.
 */
const OFFICIAL_DEFAULTS = {
    computeMs: 60_000,
    maxWallMs: 600_000,
    maxOutputBytes: 67_108_864,
};
/**
 * Single-slot completion retention fields, whose defaults come directly from
 * `src/realm/protocol.ts`.
 */
const COMPLETION_RETENTION_FIELDS = [
    'maxCompletionRetainedBytes',
    'maxCompletionRetainedNodes',
    'maxCompletionOpaqueBytes',
    'maxCompletionOpaqueNodes',
];
/**
 * Completion projection ceilings, restated here so the host schema can publish
 * the defaults from `DEFAULT_COMPLETION_PROJECTION_LIMITS` in
 * `src/realm/protocol.ts`.
 */
const COMPLETION_PROJECTION_DEFAULTS = {
    maxCompletionFullBytes: 65_536,
    maxCompletionProjectionBytes: 4_096,
};
const COMPLETION_PROJECTION_FIELDS = [
    'maxCompletionFullBytes',
    'maxCompletionProjectionBytes',
];
const DEFAULT_MAX_OLD_GENERATION_SIZE_MB = 64;
const DEFAULT_MAX_ACTIVE_REALMS = 32;
const DEFAULT_MAX_IDLE_MS = 600_000;
const DEFAULT_MAX_HOST_CALLS_PER_RUN = 200;
const DEFAULT_MAX_PARALLEL_HOST_CALLS_PER_RUN = 16;
export const Config = z.object({
    stateDirectory: z.string().required(),
    computeMs: z.number(),
    maxWallMs: z.number(),
    maxOutputBytes: z.number(),
    maxOldGenerationSizeMb: z.number(),
    maxActiveRealms: z.natural().min(1).default(DEFAULT_MAX_ACTIVE_REALMS),
    maxIdleMs: z.natural().min(1).default(DEFAULT_MAX_IDLE_MS),
    maxHostCallsPerRun: z.natural().min(1).default(DEFAULT_MAX_HOST_CALLS_PER_RUN),
    maxParallelHostCallsPerRun: z.natural().min(1).default(DEFAULT_MAX_PARALLEL_HOST_CALLS_PER_RUN),
    maxCompletionRetainedBytes: z.natural().min(1).default(DEFAULT_COMPLETION_RETENTION_LIMITS.maxCompletionRetainedBytes),
    maxCompletionRetainedNodes: z.natural().min(1).default(DEFAULT_COMPLETION_RETENTION_LIMITS.maxCompletionRetainedNodes),
    maxCompletionOpaqueBytes: z.natural().min(1).default(DEFAULT_COMPLETION_RETENTION_LIMITS.maxCompletionOpaqueBytes),
    maxCompletionOpaqueNodes: z.natural().min(1).default(DEFAULT_COMPLETION_RETENTION_LIMITS.maxCompletionOpaqueNodes),
    maxCompletionFullBytes: z.natural().min(1).default(COMPLETION_PROJECTION_DEFAULTS.maxCompletionFullBytes),
    maxCompletionProjectionBytes: z.natural().min(1).default(COMPLETION_PROJECTION_DEFAULTS.maxCompletionProjectionBytes),
});
/** Per-run realm ceilings, matching the official budgets wherever they are shared. */
function realmBudgets(config) {
    return {
        computeMs: config.computeMs ?? OFFICIAL_DEFAULTS.computeMs,
        maxWallMs: config.maxWallMs ?? OFFICIAL_DEFAULTS.maxWallMs,
        maxOutputBytes: config.maxOutputBytes ?? OFFICIAL_DEFAULTS.maxOutputBytes,
        maxOldGenerationSizeMb: config.maxOldGenerationSizeMb ?? DEFAULT_MAX_OLD_GENERATION_SIZE_MB,
        maxHostCallsPerRun: config.maxHostCallsPerRun ?? DEFAULT_MAX_HOST_CALLS_PER_RUN,
        maxParallelHostCallsPerRun: config.maxParallelHostCallsPerRun ?? DEFAULT_MAX_PARALLEL_HOST_CALLS_PER_RUN,
    };
}
/** One realm's latest-completion retention ceilings, defaulted field by field. */
function completionRetentionLimits(config) {
    const limits = {};
    for (const field of COMPLETION_RETENTION_FIELDS) {
        limits[field] = config[field] ?? DEFAULT_COMPLETION_RETENTION_LIMITS[field];
    }
    return limits;
}
/** One realm's projection ceilings, defaulted field by field. */
function completionProjectionLimits(config) {
    const limits = {};
    for (const field of COMPLETION_PROJECTION_FIELDS) {
        limits[field] = config[field] ?? COMPLETION_PROJECTION_DEFAULTS[field];
    }
    return limits;
}
/**
 * Monitor this host's owner and mount the trusted `primeRealmRuntime` service.
 * The official `ptcRuntime` provider remains untouched. Realm ownership is
 * claimed lazily per requested Realm id, so unrelated host processes can share
 * durable state without sharing a live namespace.
 * @param ctx - the host context this row is mounted on.
 * @param config - validated plugin config.
 */
export async function apply(ctx, config) {
    const stateDirectory = config.stateDirectory.trim();
    if (stateDirectory.length === 0)
        throw new Error('dsh-prime-agent: stateDirectory must not be empty');
    ctx.effect(() => watchHostParent(async () => { await ctx.root.fiber.dispose(); }, { parentPid: HOST_PARENT_PID }), 'prime host parent liveness');
    // The declarative preset is registered by `presets/prime.patch.yml`; runtime
    // startup never writes profile or user configuration.
    new PrimeRealmRuntime(ctx, {
        stateDirectory,
        budgets: realmBudgets(config),
        completionRetention: completionRetentionLimits(config),
        completionProjection: completionProjectionLimits(config),
        maxActiveRealms: config.maxActiveRealms ?? DEFAULT_MAX_ACTIVE_REALMS,
        maxIdleMs: config.maxIdleMs ?? DEFAULT_MAX_IDLE_MS,
    });
}
//# sourceMappingURL=runtime.js.map