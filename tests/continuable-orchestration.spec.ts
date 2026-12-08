import FsLocal from '@deepseek-ai/dsh-fs-local'
import WorkingDirectory from '@deepseek-ai/dsh-working-directory'
import { callTool } from './fixtures/call-tool.js'
/**
 * Continuable orchestration through the model-facing `repl` entry and the
 * cell-level `agents.*` / `jobs.*` aliases, over the real DSH subagent and job
 * services. The programs under test never name a subagent or job tool
 * directly: spawn/fork/list/send/interrupt and list/output/kill are the whole
 * model-visible surface.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import type { JobSpec } from '@deepseek-ai/dsh-jobs'
import LocalJobRegistry from '@deepseek-ai/dsh-jobs-local'
import LlmRuntime, { ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import SessionQueryEngine from '@deepseek-ai/dsh-session-query'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { SubagentProvider, SubagentResult } from '@deepseek-ai/dsh-subagent'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as ToolJobs from '@deepseek-ai/dsh-tool-jobs'
import * as ToolSubagent from '@deepseek-ai/dsh-tool-subagent'
import * as ToolSubagentControl from '@deepseek-ai/dsh-tool-subagent-control'
import { REPL_TOOL_NAME } from '../src/repl/bridge.js'
import * as primeAgent from '../src/index.js'
import * as primeRuntime from '../src/runtime.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

let root: string | undefined
let context: Context | undefined
let callNumber = 0

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
  callNumber = 0
})

async function ownerAgent(idValue: string): Promise<Agent> {
  const sessionId = SessionId(idValue)
  return (await context!.agents.create({ sessionId, meta: { cwd: root } })).agent
}

/** Query implementation needed by the official continuable-subagent catalog. */
class TestSessionQuery extends SessionQueryEngine {
  override searchSessions(): Promise<never> {
    return Promise.reject(new Error('session search is not configured in this test'))
  }

  override searchEvents(): Promise<never> {
    return Promise.reject(new Error('event search is not configured in this test'))
  }
}

/** Run one cell through the sole model-facing entry and return its completion. */
async function completes(agent: Agent, code: string): Promise<{ logs: string[], result?: unknown }> {
  const execution = await callTool(context!, {
    callId: ToolCallId(`continuable-orchestration-${++callNumber}`),
    name: REPL_TOOL_NAME,
    arguments: { code },
    signal: new AbortController().signal,
    agent,
  })
  if (execution.isError) throw new Error(`repl failed unexpectedly: ${execution.error.message}`)
  if (!isRecord(execution.value) || !Array.isArray(execution.value.logs)
    || !execution.value.logs.every(log => typeof log === 'string')) {
    throw new Error('invalid repl result')
  }
  return {
    logs: execution.value.logs as string[],
    ...('result' in execution.value ? { result: execution.value.result } : {}),
  }
}

/**
 * One scripted provider whose parallel-label foreground runs are gated behind
 * a barrier, so a test can prove the two spawns genuinely overlapped.
 */
function scriptedProvider(name: string, started: string[], local = true): SubagentProvider {
  let releaseParallel: () => void = () => {}
  const parallelBarrier = new Promise<void>((resolve) => { releaseParallel = resolve })
  return {
    name,
    capabilities: { outputSchema: false, depthLimit: false, toolFilter: false, persona: false },
    inheritsParentContext: name === 'scripted-fork',
    async start(request) {
      if (request.label?.startsWith('parallel-')) {
        started.push(request.label)
        if (started.length === 2) releaseParallel()
        await parallelBarrier
        return {
          id: SessionId(`child-${request.label}`),
          localAgent: undefined,
          result: Promise.resolve({
            output: [{ type: 'text', text: `done ${request.label}` }], stopReason: 'completed',
          }),
          dispose: () => Promise.resolve(),
        }
      }
      // Foreground runs outside the parallel pair are not used by these tests.
      return {
        id: SessionId(`child-of-${request.parent.id}`),
        localAgent: undefined,
        result: new Promise<SubagentResult>(() => {}),
        dispose: () => Promise.resolve(),
      }
    },
    ...(local ? { async prepareContinuable() { return {} } } : {}),
  }
}

describe('continuable orchestration through the model-facing repl', () => {
  /** Boot the shipped continuable composition: real child materialization and the agents/jobs aliases. */
  async function bootContinuable(started: string[], batchProvider?: SubagentProvider): Promise<Agent> {
    root = await mkdtemp(join(tmpdir(), 'dsh-continuable-orchestration-'))
    context = new Context()
    await context.plugin(SystemPrompt)
    await context.plugin(ToolRuntime)
    await context.plugin(LlmRuntime)
    await context.plugin(SessionStore)
    await context.plugin(AgentRegistry)
    await context.plugin(SubagentRuntime)
    await context.plugin(SessionProjectionRegistry)
    await context.plugin(FsLocal)
    await context.plugin(WorkingDirectory)
    await context.plugin(JsonlSessionPersistence, { root: join(root, 'sessions'), compression: 'none' })
    await context.plugin(AgentLoop, { agents: [] })
    await context.plugin(TestSessionQuery)
    await context.plugin(LocalJobRegistry)
    await context.plugin(ToolJobs, {})
    context.subagents.registerProvider(scriptedProvider('scripted', started))
    context.subagents.registerProvider(scriptedProvider('scripted-fork', started))
    context.subagents.registerProvider(scriptedProvider('scripted-external', started, false))
    if (batchProvider !== undefined) context.subagents.registerProvider(batchProvider)
    await context.plugin(ToolSubagent, {
      provider: batchProvider?.name ?? 'scripted', toolName: 'subagent', maxDepth: 'provider-managed',
    })
    await context.plugin(ToolSubagent, {
      provider: 'scripted-fork', toolName: 'subagent_fork', maxDepth: 'provider-managed',
    })
    await context.plugin(ToolSubagent, {
      provider: 'scripted-external', toolName: 'probe_delegate', maxDepth: 'provider-managed',
    })
    await context.plugin(ToolSubagentControl)
    await context.plugin(primeRuntime, { stateDirectory: join(root, 'state') })
    await context.plugin(primeAgent, { stateDirectory: join(root, 'state') })
    return ownerAgent('continuable-parent')
  }

  it('exposes only the documented agents and jobs aliases in every cell', async () => {
    const agent = await bootContinuable([])

    const surface = await completes(agent, `({ agents: Object.keys(agents).sort(), jobs: Object.keys(jobs).sort() })`)
    expect(surface.result).toEqual({
      agents: ['collect', 'fork', 'interrupt', 'list', 'query', 'queryMany', 'send', 'spawn', 'spawn_many', 'wait'],
      jobs: ['kill', 'list', 'output'],
    })
  }, 30_000)

  it('binds board tools to the caller’s tree even if another root is supplied', async () => {
    const primary = await bootContinuable([])
    const other = await ownerAgent('independent-root')
    const posted = await completes(primary, `({ data: await tools.board_post({ topic: 'review', message: 'first tree' }) })`)
    expect(posted.result).toMatchObject({ data: { post: { author: { sessionId: primary.id } } } })
    const outside = await completes(other, `({ data: await tools.board_read({ root: 'continuable-parent' }) })`)
    expect(outside.result).toEqual({ data: { posts: [], latestSeq: 0, hasMore: false } })
  })

  it('admits independent external activations concurrently from the REPL', async () => {
    const started: string[] = []
    const agent = await bootContinuable(started)

    const run = await completes(agent, `
      await Promise.all([
        tools.probe_delegate({ name: 'first', description: 'parallel-one', prompt: 'one' }),
        tools.probe_delegate({ name: 'second', description: 'parallel-two', prompt: 'two' }),
      ])
    `)
    expect(started.sort()).toEqual(['parallel-one', 'parallel-two'])
    expect(run.result).toEqual([
      { kind: 'activation', name: 'first' },
      { kind: 'activation', name: 'second' },
    ])
  }, 30_000)

  it('preflights a whole batch and returns admitted handles on partial failure', async () => {
    const started: Array<string | undefined> = []
    const bothStarted = Promise.withResolvers<void>()
    const agent = await bootContinuable([], {
      name: 'test-batch',
      capabilities: { outputSchema: false, depthLimit: false, toolFilter: false, persona: false },
      async start({ label }) {
        started.push(label)
        if (started.length === 2) bothStarted.resolve()
        await bothStarted.promise
        if (label === 'bad') throw new Error('scripted admission error')
        return {
          id: SessionId('batch-' + label), localAgent: undefined,
          result: Promise.resolve({ output: [{ type: 'text', text: 'done ' + label }], stopReason: 'completed' }),
          dispose: async () => {},
        }
      },
    })

    const invalid = await completes(agent, `
      try {
        await agents.spawn_many({ specs: [{ name: 'valid', prompt: 'a' }, { name: 'lead', prompt: 'b' }] })
      } catch (error) { console.log(error.message) }
    `)
    expect(invalid.logs.join(' ')).toContain('Invalid subagent name')
    expect(started).toEqual([])

    const admitted = await completes(agent, `
      ({ rows: await agents.spawn_many({
        max_concurrency: 2,
        specs: [{ name: 'bad', prompt: 'a' }, { name: 'good', prompt: 'b' }, { name: 'queued', prompt: 'c' }]
      }) })
    `)
    expect(started.sort()).toEqual(['bad', 'good'])
    expect(admitted.result).toMatchObject({ rows: [
      { name: 'bad', status: 'failed', error: expect.stringContaining('scripted admission error') },
      { name: 'good', status: 'started', activation: { kind: 'activation', name: 'good' } },
      { name: 'queued', status: 'skipped' },
    ] })
    const settled = await completes(agent, "({ rows: await agents.collect({ targets: 'good', timeout_ms: 1000 }) })")
    expect(settled.result).toMatchObject({ rows: [{ name: 'good', status: 'settled', stop_reason: 'completed', output: 'done good' }] })
  }, 30_000)

  it('waits for selected children, preserves selection order, and returns running snapshots', async () => {
    const runs = new Map<string, (value: SubagentResult) => void>()
    const agent = await bootContinuable([], {
      name: 'test-collect',
      capabilities: { outputSchema: false, depthLimit: false, toolFilter: false, persona: false },
      async start({ label }) {
        const outcome = Promise.withResolvers<SubagentResult>()
        runs.set(label!, outcome.resolve)
        return {
          id: SessionId('collect-' + label), localAgent: undefined, result: outcome.promise,
          dispose: async () => { outcome.resolve({ output: [], stopReason: 'aborted' }) },
        }
      },
    })
    const admitted = await completes(agent, `
      const batch = await agents.spawn_many({ specs: ['alpha','beta','unrelated'].map(name => ({ name, prompt: name })) })
      const result = { rows: batch }
      result
    `)
    expect(admitted.result).toMatchObject({ rows: [{ status: 'started' }, { status: 'started' }, { status: 'started' }] })

    const finish = (name: string, stopReason: SubagentResult['stopReason']) => {
      runs.get(name)!({ output: [{ type: 'text', text: name + ' report' }], stopReason })
    }
    finish('unrelated', 'completed')
    const waiting = await completes(agent, `
      ({ rows: await agents.collect({ targets: [batch[1].activation, 'alpha'], wait_any: true, timeout_ms: 30 }) })
    `)
    expect(waiting.result).toMatchObject({ rows: [
      { name: 'beta', status: 'running' }, { name: 'alpha', status: 'running' },
    ] })

    const collected = completes(agent, `
      ({ rows: await agents.collect({ targets: [batch[1].activation, 'alpha'], wait_any: true, timeout_ms: 1000 }) })
    `)
    finish('beta', 'error')
    expect((await collected).result).toMatchObject({ rows: [
      { name: 'beta', status: 'settled', stop_reason: 'error', output: 'beta report' },
      { name: 'alpha', status: 'running' },
    ] })

    const all = completes(agent, "({ rows: await agents.collect({ targets: ['alpha','beta'], timeout_ms: 1000 }) })")
    finish('alpha', 'completed')
    expect((await all).result).toMatchObject({ rows: [
      { name: 'alpha', status: 'settled', stop_reason: 'completed', output: 'alpha report' },
      { name: 'beta', status: 'settled', stop_reason: 'error' },
    ] })
    const outsider = await ownerAgent('outside-collect-parent')
    const forbidden = await completes(outsider, `try {
      await agents.collect({ targets: 'collect-alpha' })
    } catch (error) { console.log(error.message) }`)
    expect(forbidden.logs.join(' ')).toContain('Unknown direct child')
  }, 30_000)

  it('admits a continuable child, keeps its handle live, and manages it through the aliases', async () => {
    const agent = await bootContinuable([])

    // Admission returns a durable child id and the parent keeps working instead
    // of waiting for the child; the handle stays in the live namespace.
    const admitted = await completes(agent, `
      const child = await agents.spawn({ name: 'researcher', description: 'background research', prompt: 'Find the answer' })
      if (child.kind !== 'activation') throw new Error('expected activation')
      const childName = child.name
      const progress = ['parent kept working']
      const out = { child, childName, progress }
      out
    `)
    expect(admitted.result).toMatchObject({
      progress: ['parent kept working'],
      child: { kind: 'activation', name: 'researcher' },
    })

    // The next cell still sees the handle and drives the child through the
    // roster, follow-up, and interrupt aliases — never through a job tool.
    const managed = await completes(agent, `
      const roster = await agents.list({})
      const sent = await agents.send({ agent: childName, message: 'summarize the findings' })
      const stopped = await agents.interrupt({ agent: childName })
      const out = { roster, sent, stopped }
      out
    `)
    const managedValue = managed.result as {
      roster: Array<{ name: string }>,
      sent: { messageId: string },
      stopped: { accepted: boolean },
    }
    expect(managedValue.roster.some(item => item.name === 'researcher')).toBe(true)
    expect(typeof managedValue.sent.messageId).toBe('string')
    expect(managedValue.stopped.accepted).toBe(true)
  }, 60_000)
})

describe('job ownership through the jobs aliases', () => {
  async function bootJobs(idValue: string): Promise<Agent> {
    root = await mkdtemp(join(tmpdir(), 'dsh-jobs-orchestration-'))
    context = new Context()
    await context.plugin(SystemPrompt)
    await context.plugin(ToolRuntime)
    await context.plugin(LlmRuntime)
    await context.plugin(SessionStore)
    await context.plugin(SessionProjectionRegistry)
    await context.plugin(AgentRegistry)
    await context.plugin(AgentLoop, { agents: [] })
    await context.plugin(LocalJobRegistry)
    await context.plugin(ToolJobs, {})
    await context.plugin(primeRuntime, { stateDirectory: join(root, 'state') })
    await context.plugin(primeAgent, { stateDirectory: join(root, 'state'), requireOrchestrationTools: false })
    return ownerAgent(idValue)
  }

  function startJob(agent: Agent, run: JobSpec['run']): string {
    return context!.jobs.start({ kind: 'bash', label: 'Test job', owner: agent.id, run })
  }

  it('cancels a running job once and keeps its terminal result', async () => {
    const agent = await bootJobs('jobs-parent')
    let cancellations = 0
    const id = startJob(agent, () => {
      const { promise: done, resolve } = Promise.withResolvers<{ status: 'killed' }>()
      return { done, cancel() { cancellations += 1; resolve({ status: 'killed' }) } }
    })

    const { result } = await completes(agent, `
      const jobId = ${JSON.stringify(id)}
      const kill = await jobs.kill({ job_id: jobId, reason: 'no longer needed' })
      const output = await jobs.output({ job_id: jobId, wait: true })
      const again = await jobs.kill({ job_id: jobId })
      const listed = await jobs.list({})
      ;({ kill, output, again, listed })
    `)
    expect(result).toMatchObject({
      kill: { outcome: 'cancellation-requested' },
      output: { job: { status: 'killed' } },
      again: { outcome: 'already-finished', job: { status: 'killed' } },
      listed: expect.arrayContaining([expect.objectContaining({ status: 'killed' })]),
    })
    expect(cancellations).toBe(1)
  }, 30_000)

  it('keeps a failed job terminal across repeated output reads', async () => {
    const agent = await bootJobs('jobs-failed')
    const id = startJob(agent, job => {
      job.append('boom')
      return { cancel() {}, done: Promise.resolve({ status: 'failed' }) }
    })

    const { result } = await completes(agent, `
      const jobId = ${JSON.stringify(id)}
      const first = await jobs.output({ job_id: jobId, wait: true })
      const second = await jobs.output({ job_id: jobId })
      ;({ first, second })
    `)
    expect(result).toMatchObject({
      first: { job: { status: 'failed' } },
      second: { job: { status: 'failed' } },
    })
  }, 30_000)
})
