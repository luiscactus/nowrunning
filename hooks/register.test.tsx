import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'now-running',
  component: 'Pane',
  requestId: 'now-running',
  props: {
    title: 'Now',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const BAND = {
  plugin: 'now-running',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: true,
    maxRows: 2,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 2 },
    view: {},
  },
} as const

function engine(on: any, opts: { isPlaced?: boolean; platform?: string } = {}) {
  let t = 1_000_000
  on('clock.now', () => ({ value: (t += 1000) }))
  on('clock.every', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', () => ({ value: { command: 'now' } }))
  on('ui.open', () => ({
    value: opts.isPlaced === false ? { isPlaced: false, reason: 'no surface here places panes' } : { isPlaced: true },
  }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: unknown, e: any) => ({ turnId: e.turnId }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: opts.platform ?? 'linux' } }))
}

test('a finished tool call shows under Recent with its label', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: {} }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'npm test' })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /✓ Bash \d+s · npm test/ }))?.text).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /THINKING/ }))?.text).toMatch(/1 tools done/)
    expect((await ui.find({ type: 'Text', text: /Nothing running/ }))?.text).toBe('Nothing running.')
    await ui.unmount()
  }
})

test('a background shell shows in yellow until its notification ends it', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b42' } }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true })

  let band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await band.find({ type: 'Text', text: /BACKGROUND 1/ }))?.text).toMatch(/shell npm run dev/)
  await band.unmount()

  await $.session.append({
    uuid: 'u1',
    door: 'attachment',
    origin: { kind: 'engine' },
    message: {
      type: 'user',
      role: 'user',
      content: [{ type: 'text', text: '<task-notification>\n<task-id>b42</task-id>\n<status>completed</status>\n</task-notification>' }],
    },
  } as any)

  band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await band.find({ type: 'Text', text: /BACKGROUND DONE/ }))?.text).toMatch(/npm run dev/)
  await band.unmount()

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ type: 'Text', text: /completed after/ }))?.text).toMatch(/npm run dev/)
  await pane.unmount()
})

test('an empty session draws no band and says so in the pane', async ($, on) => {
  engine(on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })

  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await band.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await band.unmount()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /No turn yet/ }))?.text).toBe('No turn yet.')
  await ui.unmount()
})

test('where no pane can be placed, /now answers with the same content as text', async ($, on) => {
  engine(on, { isPlaced: false })
  on('tool.call', (_: unknown, e: any) =>
    e.tool === 'Bash' && e.run_in_background
      ? { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b7' } }
      : { result: {} },
  )

  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'npm test' })
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true })

  const out = await $.command.run({ command: 'now', args: '' } as any)
  const text = (out as { text: string }).text
  expect(text).toContain('This turn')
  expect(text).toMatch(/🔵 Working for \d+s · 2 tools done/)
  expect(text).toMatch(/🟡 shell npm run dev · running \d+s/)
  expect(text).toMatch(/✓ Bash \d+s · npm test/)
  expect(text).not.toContain('could not be placed')
})

test('/now text answers with text even where the pane can be placed', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const out = await $.command.run({ command: 'now', args: 'text' } as any)
  expect((out as { text: string }).text).toContain('Nothing running.')
  const opened = await $.command.run({ command: 'now', args: '' } as any)
  expect((opened as { text: string }).text).toBe('Now pane opened.')
})

test('on Windows the line uses symbols the default console font has', async ($, on) => {
  engine(on, { platform: 'windows' })
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b9' } }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', run_in_background: true })

  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const row = (await band.find({ type: 'Text', text: /BACKGROUND 1/ }))?.text ?? ''
  expect(row).toContain('♦ BACKGROUND 1')
  expect(row).not.toContain('◆')
  await band.unmount()
})
