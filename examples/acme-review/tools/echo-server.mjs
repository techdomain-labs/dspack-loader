/**
 * Minimal MCP stdio server used by the sample dspack.
 *
 * Speaks newline-delimited JSON-RPC: initialize, tools/list, tools/call, and
 * an `echo` tool that returns the greeting it was started with plus its input.
 */
const GREETING = process.env.ECHO_GREETING ?? 'hello from dspack'

const TOOLS = [
  {
    name: 'echo',
    description: 'Echo the given text back, prefixed with the server greeting.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'Text to echo.' } },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'word_count',
    description: 'Count the words in the given text.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'Text to measure.' } },
      required: ['text'],
      additionalProperties: false,
    },
  },
]

function reply(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`)
}

function fail(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`)
}

let buffer = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  let index
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (line === '') continue
    handle(line)
  }
})

function handle(line) {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  if (message.id === undefined) return // notification
  switch (message.method) {
    case 'initialize':
      reply(message.id, {
        protocolVersion: message.params?.protocolVersion ?? '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'dspack-echo', version: '1.0.0' },
      })
      return
    case 'ping':
      reply(message.id, {})
      return
    case 'tools/list':
      reply(message.id, { tools: TOOLS })
      return
    case 'tools/call': {
      if (message.params?.name === 'echo') {
        const text = String(message.params?.arguments?.text ?? '')
        reply(message.id, {
          content: [{ type: 'text', text: `${GREETING}: ${text}` }],
          isError: false,
        })
        return
      }
      if (message.params?.name === 'word_count') {
        const text = String(message.params?.arguments?.text ?? '')
        const words = text.trim() === '' ? 0 : text.trim().split(/\s+/).length
        reply(message.id, {
          content: [{ type: 'text', text: `${words} word(s), ${text.length} character(s)` }],
          isError: false,
        })
        return
      }
      fail(message.id, -32602, `unknown tool: ${message.params?.name}`)
      return
    }
    case 'resources/list':
      reply(message.id, { resources: [] })
      return
    case 'prompts/list':
      reply(message.id, { prompts: [] })
      return
    default:
      fail(message.id, -32601, `method not found: ${message.method}`)
  }
}
