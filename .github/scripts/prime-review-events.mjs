/** Extract the decision and its public blocker summary from the review events. */
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

const blockedDecisions = new Set([
  'BLOCKED', 'BLOCKED_MISSING_INPUT', 'BLOCKED_PERMISSIONS',
  'BLOCKED_POLICY_CONFLICT', 'BLOCKED_VERIFICATION', 'BLOCKED_OTHER',
])
const allowedDecisions = new Set(['UPDATED', 'NO_PORT_NEEDED', ...blockedDecisions])
const editingTools = new Set(['edit', 'create', 'apply_patch'])
const stats = { invalidLines: 0, modelCalls: 0, modelErrors: 0, sessionErrors: 0, edits: 0, patches: 0, reviewEdits: 0, failedEdits: 0, deniedEdits: 0 }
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
      if (editingTools.has(data?.toolName)) {
        pendingEdits.add(data.toolCallId)
        stats.edits++
        if (data.toolName === 'apply_patch') stats.patches++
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

let decision = allowedDecisions.has(finalMessage) ? finalMessage : finalMessage ? 'INVALID' : 'MISSING'
let blockedReason = ''
if (finalMessage.startsWith('{')) {
  let reply
  try {
    reply = JSON.parse(finalMessage)
  } catch {
    // Malformed replies retain the INVALID decision.
  }
  if (blockedDecisions.has(reply?.decision)) {
    decision = reply.decision
    if (typeof reply.reason === 'string') {
      blockedReason = reply.reason
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
        .replace(/::/gu, ': :')
        .trim()
        .slice(0, 280)
    }
  }
}
console.error('Copilot review diagnostics ' + JSON.stringify({ ...stats, pendingEdits: pendingEdits.size, decision }))
if (blockedDecisions.has(decision)) {
  console.error('Copilot blocked reason: ' + (blockedReason || '(not provided)'))
}
console.log(decision)
