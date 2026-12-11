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

function engine(on: any) {
  let t = 1_000_000
  on('clock.now', () => ({ value: (t += 1000) }))
  on('clock.every', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', () => ({ value: { command: 'now' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: unknown, e: any) => ({ turnId: e.turnId }))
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
