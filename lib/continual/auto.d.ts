import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
export interface AutoRefineConfig {
    enabled: boolean;
    everyTurns: number;
    onCompaction: boolean;
    cooldownMs: number;
}
export declare const AUTO_REFINE_DEFAULTS: AutoRefineConfig;
/** Coalesce periodic and successful compaction triggers at the next safe turn boundary. */
export declare function autoRefineScheduler(ctx: Context, options: Partial<AutoRefineConfig> | undefined): (agent: Agent, turn: number) => boolean;
//# sourceMappingURL=auto.d.ts.map