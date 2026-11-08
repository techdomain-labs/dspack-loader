/** Example dspack observe hook: log the session start envelope to stderr. */
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  input += chunk
})
process.stdin.on('end', () => {
  try {
    const payload = JSON.parse(input)
    process.stderr.write(`session-start: ${payload?.dspack?.id} session=${payload?.session?.id}\n`)
  } catch {
    process.stderr.write('session-start: invalid envelope\n')
  }
  process.stdout.write(JSON.stringify({ ok: true }))
})
