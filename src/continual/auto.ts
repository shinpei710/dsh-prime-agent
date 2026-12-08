import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-compaction'
import type { Session } from '@deepseek-ai/dsh-session'

export interface AutoRefineConfig {
  enabled: boolean
  everyTurns: number
  onCompaction: boolean
  cooldownMs: number
}

export const AUTO_REFINE_DEFAULTS: AutoRefineConfig = {
  enabled: false,
  everyTurns: 8,
  onCompaction: true,
  cooldownMs: 10 * 60 * 1000,
}

interface Schedule {
  lastTurn: number
  lastAttemptAt: number
}

/** Coalesce periodic and successful compaction triggers at the next safe turn boundary. */
export function autoRefineScheduler(ctx: Context, options: Partial<AutoRefineConfig> | undefined) {
  const config = { ...AUTO_REFINE_DEFAULTS, ...options }
  if (typeof config.enabled !== 'boolean' || typeof config.onCompaction !== 'boolean'
    || !Number.isSafeInteger(config.everyTurns) || config.everyTurns < 1
    || !Number.isSafeInteger(config.cooldownMs) || config.cooldownMs < 0) {
    throw new Error('prime-agent: invalid autoRefine configuration')
  }

  const compacted = new WeakSet<Session>()
  const schedule = new WeakMap<Agent, Schedule>()
  if (config.enabled && config.onCompaction) {
    ctx.on('session/event', (session, event) => {
      if (event.type === 'compaction/end' && event.data.error === undefined) compacted.add(session)
    })
  }

  return (agent: Agent, turn: number): boolean => {
    if (!config.enabled || agent.session.header.origin === 'subagent'
      || agent.inbox.nextStep.length > 0 || agent.inbox.nextTurn.length > 0) return false
    const now = performance.now()
    const previous = schedule.get(agent)
    if (previous !== undefined && (turn === previous.lastTurn || now - previous.lastAttemptAt < config.cooldownMs)) return false
    if (turn - (previous?.lastTurn ?? 0) < config.everyTurns && !compacted.has(agent.session)) return false
    compacted.delete(agent.session)
    schedule.set(agent, { lastTurn: turn, lastAttemptAt: now })
    return true
  }
}
