import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecutionInput, ToolExecutionResult } from '@deepseek-ai/dsh-tools'

/** Submit one model-shaped call through the executor selected for the Agent. */
export async function callTool(ctx: Context, input: ToolExecutionInput): Promise<ToolExecutionResult> {
  const { results } = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: input.callId, name: input.name, arguments: JSON.stringify(input.arguments) }],
    signal: input.signal,
    ...(input.agent === undefined ? {} : { agent: input.agent }),
  })
  const outcome = results[0]
  if (outcome === undefined) throw new Error(`No executor outcome for ${input.name}`)
  return outcome.result
}
