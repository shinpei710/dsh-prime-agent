/** Extract the decision and print diagnostics without publishing model or tool content. */
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

const allowedDecisions = new Set([
  'UPDATED', 'NO_PORT_NEEDED', 'BLOCKED', 'BLOCKED_MISSING_INPUT', 'BLOCKED_PERMISSIONS',
  'BLOCKED_POLICY_CONFLICT', 'BLOCKED_VERIFICATION', 'BLOCKED_OTHER',
])
const stats = { invalidLines: 0, modelCalls: 0, modelErrors: 0, sessionErrors: 0, edits: 0, reviewEdits: 0, failedEdits: 0, deniedEdits: 0 }
const pendingEdits = new Set()
let finalMessage = ''

for await (const line of createInterface({ input: createReadStream(process.argv[2]), crlfDelay: Infinity })) {
  if (!line.trim()) continue
  let event
  try {
    event = JSON.parse(line)
  } catch {
    stats.invalidLines++
    continue
  }

  const data = event?.data
  switch (event?.type) {
    case 'model.call_finished':
      stats.modelCalls++
      if (data?.outcome !== 'success') stats.modelErrors++
      break
    case 'session.error':
      stats.sessionErrors++
      break
    case 'tool.execution_start':
      if (data?.toolName === 'edit') {
        pendingEdits.add(data.toolCallId)
        stats.edits++
        const path = data.arguments?.path
        if (typeof path === 'string' && /(?:^|\/)docs\/upstream-adaptations\.md$/u.test(path)) stats.reviewEdits++
      }
      break
    case 'tool.execution_complete':
      if (pendingEdits.delete(data?.toolCallId) && data.success !== true) {
        stats.failedEdits++
        if (data.error?.code === 'denied') stats.deniedEdits++
      }
      break
    case 'assistant.message':
      if (typeof data?.content === 'string' && data.content.trim()) finalMessage = data.content.trim()
      break
  }
}

const decision = allowedDecisions.has(finalMessage) ? finalMessage : finalMessage ? 'INVALID' : 'MISSING'
console.error('Copilot review diagnostics ' + JSON.stringify({ ...stats, pendingEdits: pendingEdits.size, decision }))
console.log(decision)
