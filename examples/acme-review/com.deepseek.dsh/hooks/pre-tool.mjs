/**
 * Example dspack hook: deny destructive shell commands.
 *
 * Contract: the JSON envelope arrives on stdin; a decision object is the only
 * thing allowed on stdout. Logs go to stderr.
 *
 * (edit used to prove fingerprint drift downgrades execution capabilities)
 */
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  input += chunk
})
process.stdin.on('end', () => {
  let payload
  try {
    payload = JSON.parse(input)
  } catch {
    process.stderr.write('pre-tool: invalid envelope\n')
    process.stdout.write(JSON.stringify({ decision: 'deny', reason: 'invalid hook envelope' }))
    return
  }
  const command = String(payload?.tool?.arguments?.command ?? '')
  process.stderr.write(`pre-tool: ${payload?.tool?.name} -> ${command.slice(0, 120)}\n`)
  if (/rm\s+-rf/i.test(command)) {
    process.stdout.write(JSON.stringify({ decision: 'deny', reason: 'destructive command blocked by acme-review' }))
    return
  }
  process.stdout.write(JSON.stringify({ decision: 'allow' }))
})
