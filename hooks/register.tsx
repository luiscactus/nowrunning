import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Bg, Finished, Running, Turn } from '../types'

const PANE = 'now-running'
const TITLE = 'Now'
const KEEP = 30

/** One color per kind of status. */
const BLUE = '#3b82f6' // running now, in the foreground
const YELLOW = '#eab308' // running in the background
const GREEN = '#22c55e' // finished fine
const RED = '#ef4444' // failed, stopped or interrupted

const running = atom({ plugin: 'now-running', key: 'running' } as const, [], {
  shape: 'running-1',
})
const recent = atom({ plugin: 'now-running', key: 'recent' } as const, [], {
  shape: 'recent-1',
})
const turn = atom({ plugin: 'now-running', key: 'turn' } as const, null, {
  shape: 'turn-1',
})
const bg = atom({ plugin: 'now-running', key: 'bg' } as const, [], {
  shape: 'bg-1',
})
const tick = atom({ plugin: 'now-running', key: 'tick' } as const, 0)

type Seg = { t: string; c?: string; b?: boolean; dim?: boolean }

/** The symbols drawn; Windows' default console font lacks some, so it gets plainer ones. */
type Glyphs = { run: string; bg: string; ok: string; bad: string; sub: string }
const FANCY: Glyphs = { run: '●', bg: '◆', ok: '✓', bad: '✗', sub: '↳ ' }
const PLAIN: Glyphs = { run: '●', bg: '♦', ok: '√', bad: '×', sub: '└ ' }
let g: Glyphs = FANCY

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim()

  return one.length > max ? one.slice(0, max - 1) + '…' : one
}

/** A short, human label for what a tool call is doing. */
function labelOf(e: { tool: string }): string {
  const a = e as unknown as Record<string, unknown>
  const s = (k: string) => (typeof a[k] === 'string' ? (a[k] as string) : '')
  const base = (p: string) => p.split('/').filter(Boolean).pop() ?? p

  return clip(
    s('description') ||
      s('command') ||
      (s('file_path') && base(s('file_path'))) ||
      (s('notebook_path') && base(s('notebook_path'))) ||
      s('pattern') ||
      s('url') ||
      s('query') ||
      s('skill') ||
      s('prompt'),
    70,
  )
}

function secs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}s`

  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
}

/** The background task a tool call started, read from its result, if any. */
function bgOf(
  tool: string,
  label: string,
  result: unknown,
): Omit<Bg, 'startedAt' | 'status' | 'endedAt'> | null {
  const r = (result ?? {}) as Record<string, unknown>
  const str = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : '')

  if (tool === 'Bash' && str('backgroundTaskId')) {
    return { id: str('backgroundTaskId'), kind: 'shell', label }
  }
  if (tool === 'Agent' && r.status === 'async_launched' && str('agentId')) {
    return { id: str('agentId'), kind: 'agent', label: clip(str('description') || label, 70) }
  }
  if (tool === 'Monitor' && str('taskId')) {
    return { id: str('taskId'), kind: 'monitor', label }
  }
  if (tool === 'Workflow' && str('taskId')) {
    return { id: str('taskId'), kind: 'workflow', label: clip(str('workflowName') || label, 70) }
  }

  return null
}

function endWord(reason: string): string {
  return reason === 'answer' || reason === 'completed'
    ? 'completed'
    : reason === 'aborted' || reason === 'killed'
      ? 'killed'
      : 'failed'
}

let ticker: { cancel: () => void } | undefined

async function finishBg($: EngineInterface, id: string, status: string) {
  const at = await $.clock.now()
  await update($, bg, list => {
    const marked = list.map(one =>
      one.id === id && one.status === 'running' ? { ...one, status, endedAt: at } : one,
    )
    const live = marked.filter(one => one.status === 'running')
    const ended = marked.filter(one => one.status !== 'running').slice(-10)

    return [...live, ...ended]
  })
}

/** Recomputes the status line, which shows plain text: colored dots stand in for color. */
async function refresh($: EngineInterface) {
  const now = await $.clock.now()
  const live = await read($, running)
  const t = await read($, turn)
  const tasks = (await read($, bg)).filter(one => one.status === 'running')
  const back = tasks.length > 0 ? ` · 🟡 ${tasks.length} in background` : ''
  const first = live[0]

  if (first) {
    const more = live.length > 1 ? ` (+${live.length - 1})` : ''
    $.ui.status(
      `🔵 ${first.tool}: ${first.label || '…'} · ${secs(now - first.startedAt)}${more}${back}`,
    )
  } else if (t && t.endedAt === null) {
    $.ui.status(`🔵 thinking · ${secs(now - t.startedAt)} · ${t.tools} tools${back}`)
  } else if (t && t.endedAt !== null) {
    const isOk = t.outcome === 'answer'
    const bad = t.errors > 0 ? ` · 🔴 ${t.errors} failed` : ''
    $.ui.status(
      `${isOk ? '🟢 done' : `🔴 ${t.outcome ?? 'ended'}`} in ${secs(t.endedAt - t.startedAt)} · ${t.tools} tools${bad}${back}`,
    )
  } else if (tasks.length > 0) {
    $.ui.status(`🟡 ${tasks.length} in background: ${tasks.map(one => one.label).join(', ')}`)
  } else {
    $.ui.status(undefined)
  }
}

async function isBusy($: EngineInterface): Promise<boolean> {
  const t = await read($, turn)

  return (
    (await read($, running)).length > 0 ||
    (t !== null && t.endedAt === null) ||
    (await read($, bg)).some(one => one.status === 'running')
  )
}

function stopTicking() {
  ticker?.cancel()
  ticker = undefined
}

/** Redraws every second while anything runs, so the timers move. */
function startTicking($: EngineInterface) {
  if (ticker) return
  ticker = $.clock.every(1000, async () => {
    await update($, tick, n => n + 1)
    await refresh($)
    if (!(await isBusy($))) stopTicking()
  })
}

/** The one line of what is happening now: a colored tag, then the details. */
function nowLine(now: number, live: Running[], t: Turn | null): Seg[] | null {
  const first = live[0]

  if (first) {
    const more = live.length > 1 ? `  +${live.length - 1} more` : ''

    return [
      { t: `${g.run} RUNNING `, c: BLUE, b: true },
      { t: `${first.isSub ? g.sub : ''}${first.tool}`, b: true },
      { t: ` ${secs(now - first.startedAt)}`, c: BLUE },
      { t: first.label ? ` · ${first.label}` : '' },
      { t: more, dim: true },
    ]
  }
  if (t && t.endedAt === null) {
    return [
      { t: `${g.run} THINKING `, c: BLUE, b: true },
      { t: `${secs(now - t.startedAt)} into the turn · ${t.tools} tools done` },
      { t: t.errors ? ` · ${t.errors} failed` : '', c: RED },
    ]
  }
  if (t && t.endedAt !== null) {
    const isOk = t.outcome === 'answer'

    return [
      isOk
        ? { t: `${g.ok} DONE `, c: GREEN, b: true }
        : { t: `${g.bad} ${(t.outcome ?? 'ended').toUpperCase()} `, c: RED, b: true },
      { t: `in ${secs(t.endedAt - t.startedAt)} · ${t.tools} tools` },
      { t: t.errors ? ` · ${t.errors} failed` : '', c: RED },
    ]
  }

  return null
}

/** The background line: what runs on, or what just finished there. */
function bgLine(now: number, tasks: Bg[]): Seg[] | null {
  const live = tasks.filter(one => one.status === 'running')

  if (live.length > 0) {
    const segs: Seg[] = [{ t: `${g.bg} BACKGROUND ${live.length} `, c: YELLOW, b: true }]
    live.forEach((one, i) => {
      segs.push({ t: i === 0 ? '' : '  ·  ', dim: true })
      segs.push({ t: `${one.kind} `, c: YELLOW })
      segs.push({ t: `${one.label} ` })
      segs.push({ t: secs(now - one.startedAt), dim: true })
    })

    return segs
  }

  const last = tasks.filter(one => one.endedAt !== null).slice(-1)[0]
  if (last && last.endedAt !== null && now - last.endedAt < 30_000) {
    const isOk = last.status === 'completed'

    return [
      {
        t: isOk ? `${g.ok} BACKGROUND DONE ` : `${g.bad} BACKGROUND ${last.status.toUpperCase()} `,
        c: isOk ? GREEN : RED,
        b: true,
      },
      { t: `${last.kind} ${last.label} ` },
      { t: `after ${secs(last.endedAt - last.startedAt)}`, dim: true },
    ]
  }

  return null
}

/**
 * True in a Remote Control session: no terminal draws it, it is not a cloud
 * session, and the Now pane is open but no surface placed it. Anything that
 * cannot be read counts as not remote, so other sessions stay as they are.
 */
async function isRemoteControl($: EngineInterface): Promise<boolean> {
  try {
    if ((await $.session.surfaces()).includes('terminal')) return false
    if ((await $.session.info()).isHosted === true) return false
    const pane = (await $.ui.panes()).find(one => one.id === PANE)

    return pane !== undefined && !pane.isPlaced
  } catch {
    return false
  }
}

/** One line under each answer, for Remote Control: how the turn ended and what runs on. */
async function summaryLine($: EngineInterface): Promise<string | null> {
  const now = await $.clock.now()
  const t = await read($, turn)
  if (!t || t.endedAt === null) return null

  const tasks = await read($, bg)
  const live = tasks.filter(one => one.status === 'running')
  const ended = tasks.filter(one => one.endedAt !== null && one.endedAt >= t.startedAt)
  const parts: string[] = []

  parts.push(
    t.outcome === 'answer'
      ? `🟢 done in ${secs(t.endedAt - t.startedAt)} · ${t.tools} tools`
      : `🔴 ${t.outcome ?? 'ended'} after ${secs(t.endedAt - t.startedAt)} · ${t.tools} tools`,
  )
  if (t.errors > 0) parts.push(`🔴 ${t.errors} failed`)
  if (live.length > 0) {
    parts.push(
      `🟡 ${live.length} in background: ${live.map(one => `${one.kind} ${clip(one.label, 40)} ${secs(now - one.startedAt)}`).join(', ')}`,
    )
  }
  for (const one of ended) {
    parts.push(`${one.status === 'completed' ? '🟢' : '🔴'} background ${one.kind} ${clip(one.label, 40)} ${one.status}`)
  }

  return parts.join(' · ')
}

/** The Now pane as plain text, for where no pane can be placed (Remote Control). */
async function snapshot($: EngineInterface): Promise<string> {
  const now = await $.clock.now()
  const live = await read($, running)
  const done = await read($, recent)
  const t = await read($, turn)
  const tasks = await read($, bg)
  const liveBg = tasks.filter(one => one.status === 'running')
  const endedBg = tasks.filter(one => one.status !== 'running').slice(-5).reverse()
  const failed = (n: number) => (n ? ` · 🔴 ${n} failed` : '')
  const lines: string[] = []

  lines.push('This turn')
  if (!t) {
    lines.push('  No turn yet.')
  } else if (t.endedAt === null) {
    lines.push(`  🔵 Working for ${secs(now - t.startedAt)} · ${t.tools} tools done${failed(t.errors)}`)
  } else if (t.outcome === 'answer') {
    lines.push(`  🟢 Finished in ${secs(t.endedAt - t.startedAt)} · ${t.tools} tools${failed(t.errors)}`)
  } else {
    lines.push(`  🔴 Ended (${t.outcome ?? 'unknown'}) after ${secs(t.endedAt - t.startedAt)} · ${t.tools} tools${failed(t.errors)}`)
  }

  lines.push('', 'Running now')
  if (live.length === 0) lines.push('  Nothing running.')
  for (const call of live) {
    lines.push(`  🔵 ${call.isSub ? g.sub : ''}${call.tool} ${secs(now - call.startedAt)}${call.label ? ` · ${call.label}` : ''}`)
  }

  lines.push('', `Background${liveBg.length ? ` (${liveBg.length} running)` : ''}`)
  if (liveBg.length === 0 && endedBg.length === 0) lines.push('  Nothing in the background.')
  for (const one of liveBg) {
    lines.push(`  🟡 ${one.kind} ${one.label} · running ${secs(now - one.startedAt)}`)
  }
  for (const one of endedBg) {
    const isOk = one.status === 'completed'
    lines.push(`  ${isOk ? '🟢' : '🔴'} ${one.kind} ${one.label} · ${one.status} after ${secs((one.endedAt ?? now) - one.startedAt)}`)
  }

  lines.push('', 'Recent')
  if (done.length === 0) lines.push('  No tool calls yet.')
  for (const call of done.slice(-10).reverse()) {
    lines.push(`  ${call.isOk ? g.ok : g.bad} ${call.isSub ? g.sub : ''}${call.tool} ${secs(call.ms)}${call.label ? ` · ${call.label}` : ''}`)
  }

  return lines.join('\n')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'now',
      description: 'Show what is running, the background tasks and how the turn stands (pane, or text with `/now text`)',
    })
    try {
      g = (await $.session.info()).platform === 'windows' ? PLAIN : FANCY
    } catch {
      g = FANCY
    }
    void $.ui.open({ id: PANE, title: TITLE })
    // A reload leaves stale foreground rows behind; background tasks run on.
    await update($, running, () => [])
    await refresh($)
    if (await isBusy($)) startTicking($)

    return next(e)
  })

  // `/now` opens the pane; where none can be placed (Remote Control), or with
  // `/now text`, it answers with the same content as plain text instead.
  on('command.run', { command: 'now' }, async ($, e) => {
    if (e.args.trim().toLowerCase() !== 'text') {
      const opened = await $.ui.open({ id: PANE, title: TITLE })
      if (opened.isPlaced) return { text: 'Now pane opened.' }
    }

    return { text: await snapshot($) }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const at = await $.clock.now()
      const fresh: Turn = { startedAt: at, endedAt: null, tools: 0, errors: 0, outcome: null }
      await update($, turn, () => fresh)
      startTicking($)
      await refresh($)
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      // A background agent's run ends with its turn.
      await finishBg($, e.agentId, endWord(e.reason))
    } else {
      const at = await $.clock.now()
      const reason = e.reason
      await update($, turn, t => (t ? { ...t, endedAt: at, outcome: reason } : t))
      await update($, running, () => [])
    }
    await refresh($)

    const res = await next(e)

    // Remote Control draws no live line: put a summary under the answer instead.
    if (e.agentId === undefined && (await isRemoteControl($))) {
      const line = await summaryLine($)
      if (line) {
        const isOwn = res.text !== e.answer && res.text.trim() !== ''

        return { ...res, text: isOwn ? `${res.text}\n${line}` : line }
      }
    }

    return res
  })

  on('tool.call', async ($, e, next) => {
    const call: Running = {
      id: e.tool_use_id,
      tool: e.tool,
      label: labelOf(e),
      isSub: e.agentId !== undefined,
      startedAt: await $.clock.now(),
    }
    await update($, running, list => [...list, call])
    startTicking($)
    await refresh($)

    let isOk = false
    try {
      const ran = await next(e)
      isOk = ran.deny === undefined && ran.isError !== true

      const task = isOk ? bgOf(e.tool, call.label, ran.result) : null
      if (task) {
        const entry: Bg = {
          ...task,
          startedAt: await $.clock.now(),
          status: 'running',
          endedAt: null,
        }
        await update($, bg, list => [...list.filter(one => one.id !== entry.id), entry])
      }
      if (isOk && e.tool === 'TaskStop') {
        const a = e as unknown as Record<string, unknown>
        const id =
          typeof a.task_id === 'string' ? a.task_id : typeof a.shell_id === 'string' ? a.shell_id : ''
        if (id) await finishBg($, id, 'killed')
      }

      return ran
    } finally {
      const ms = (await $.clock.now()) - call.startedAt
      const done: Finished = { ...call, isOk, ms }
      await update($, running, list => list.filter(one => one.id !== call.id))
      await update($, recent, list => [...list, done].slice(-KEEP))
      await update($, turn, t =>
        t ? { ...t, tools: t.tools + 1, errors: t.errors + (isOk ? 0 : 1) } : t,
      )
      await refresh($)
    }
  })

  // A background task's end comes back as a notification row in the conversation.
  on('session.append', async ($, e, next) => {
    const blocks = e.message.content as unknown as { type?: string; text?: string }[]
    const text = blocks.map(one => (one.type === 'text' ? (one.text ?? '') : '')).join('\n')

    if (text.includes('<task-notification>')) {
      const found = /<task-id>([^<]+)<\/task-id>[\s\S]*?<status>([^<]+)<\/status>/g
      for (const m of text.matchAll(found)) {
        const id = m[1]?.trim()
        const status = m[2]?.trim() ?? 'completed'
        if (id) await finishBg($, id, endWord(status))
      }
      await refresh($)
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    await read($, tick)
    const now = await $.clock.now()
    const first = nowLine(now, await read($, running), await read($, turn))
    const second = bgLine(now, await read($, bg))
    const lines = [first, second].filter((one): one is Seg[] => one !== null)

    if (lines.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const shown =
      e.props.maxRows >= 2 ? lines : [lines.flatMap((one, i) => (i ? [{ t: '   ' }, ...one] : one))]

    return (
      <Box flexDirection="column">
        {shown.map(segs => (
          <Text wrap="truncate-end">
            {segs.map(s => (
              <Text color={s.c} bold={s.b} dimColor={s.dim}>
                {s.t}
              </Text>
            ))}
          </Text>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    await read($, tick)
    const now = await $.clock.now()
    const live = await read($, running)
    const done = await read($, recent)
    const t = await read($, turn)
    const tasks = await read($, bg)
    const liveBg = tasks.filter(one => one.status === 'running')
    const endedBg = tasks
      .filter(one => one.status !== 'running')
      .slice(-5)
      .reverse()
    const rows = e.viewport?.rows ?? 30
    const room = Math.max(3, rows - 14 - live.length - liveBg.length - endedBg.length)
    // The turn's own line; running calls get their own section below.
    const line = nowLine(now, [], t)

    return (
      <Box flexDirection="column">
        <Text>
          <Text color={BLUE}>{g.run} running</Text>
          <Text>{'  '}</Text>
          <Text color={YELLOW}>{g.bg} background</Text>
          <Text>{'  '}</Text>
          <Text color={GREEN}>{g.ok} done</Text>
          <Text>{'  '}</Text>
          <Text color={RED}>{g.bad} failed</Text>
        </Text>

        <Text> </Text>
        <Text weight="bold">This turn</Text>
        {line === null ? (
          <Text dimColor>No turn yet.</Text>
        ) : (
          <Text>
            {line.map(s => (
              <Text color={s.c} bold={s.b} dimColor={s.dim}>
                {s.t}
              </Text>
            ))}
          </Text>
        )}

        <Text> </Text>
        <Text weight="bold" color={BLUE}>
          Running now
        </Text>
        {live.length === 0 && <Text dimColor>Nothing running.</Text>}
        {live.map(call => (
          <Text>
            <Text color={BLUE}>{g.run} </Text>
            <Text bold>
              {call.isSub ? g.sub : ''}
              {call.tool}
            </Text>
            <Text color={BLUE}> {secs(now - call.startedAt)}</Text>
            <Text>{call.label ? ` · ${call.label}` : ''}</Text>
          </Text>
        ))}

        <Text> </Text>
        <Text weight="bold" color={YELLOW}>
          Background
        </Text>
        {liveBg.length === 0 && endedBg.length === 0 && (
          <Text dimColor>Nothing in the background.</Text>
        )}
        {liveBg.map(one => (
          <Text>
            <Text color={YELLOW}>{g.bg} {one.kind} </Text>
            <Text>{one.label} </Text>
            <Text color={YELLOW}>{secs(now - one.startedAt)}</Text>
          </Text>
        ))}
        {endedBg.map(one => (
          <Text>
            <Text color={one.status === 'completed' ? GREEN : RED}>
              {one.status === 'completed' ? g.ok : g.bad} {one.kind}{' '}
            </Text>
            <Text dimColor>
              {one.label} · {one.status} after {secs((one.endedAt ?? now) - one.startedAt)}
            </Text>
          </Text>
        ))}

        <Text> </Text>
        <Text weight="bold">Recent</Text>
        {done.length === 0 && <Text dimColor>No tool calls yet.</Text>}
        {done
          .slice(-room)
          .reverse()
          .map(call => (
            <Text>
              <Text color={call.isOk ? GREEN : RED}>{call.isOk ? `${g.ok} ` : `${g.bad} `}</Text>
              <Text color={call.isOk ? undefined : RED}>
                {call.isSub ? g.sub : ''}
                {call.tool}
              </Text>
              <Text dimColor>
                {' '}
                {secs(call.ms)}
                {call.label ? ` · ${call.label}` : ''}
              </Text>
            </Text>
          ))}
      </Box>
    )
  })
}
