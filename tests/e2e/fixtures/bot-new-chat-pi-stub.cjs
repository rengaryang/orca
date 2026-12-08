const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const [logFile, sessionDir, ...args] = process.argv.slice(2)
if (args.includes('--version') || args.includes('-v')) {
  process.stdout.write('1.8.0\n')
  process.exit(0)
}
const index = args.indexOf('--session')
const sessionFile =
  index !== -1 ? args[index + 1] : path.join(sessionDir, `fake-${process.pid}.jsonl`)
fs.mkdirSync(path.dirname(sessionFile), { recursive: true })
if (!fs.existsSync(sessionFile)) {
  fs.writeFileSync(
    sessionFile,
    `${JSON.stringify({ type: 'session', version: 3, id: `fake-${process.pid}`, cwd: process.cwd() })}\n`
  )
}
const write = (frame) => process.stdout.write(`${JSON.stringify(frame)}\n`)
const record = (event) =>
  fs.appendFileSync(logFile, `${JSON.stringify({ pid: process.pid, sessionFile, ...event })}\n`)
const model = {
  provider: 'fake',
  id: 'fake-bot-new-chat',
  name: 'Seeded fake model',
  reasoning: false
}
let streaming = false
record({ event: 'start' })
readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return
  }
  const response = (data) =>
    write({
      ...(request.id ? { id: request.id } : {}),
      type: 'response',
      command: request.type,
      success: true,
      data
    })
  const simple = {
    get_state: {
      sessionFile,
      model,
      thinkingLevel: 'medium',
      isStreaming: streaming,
      isCompacting: false,
      pendingMessageCount: 0
    },
    get_available_models: { models: [model] },
    get_commands: { commands: [] },
    get_session_stats: { tokens: { input: 10, output: 20, total: 30 } }
  }
  if (request.type in simple) {
    return response(simple[request.type])
  }
  if (request.type === 'prompt') {
    streaming = true
    record({ event: 'prompt', message: request.message, images: request.images })
    response({})
    write({ type: 'agent_start' })
    const text = 'Seeded fake Bot stays running.'
    const message = { role: 'assistant', content: [{ type: 'text', text }], timestamp: Date.now() }
    write({ type: 'message_start', message: { ...message, content: [] } })
    write({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: text },
      message
    })
    return
  }
  record({ event: request.type })
  response({})
  if (request.type === 'abort') {
    streaming = false
    write({ type: 'agent_end' })
    write({ type: 'agent_settled' })
  }
})
