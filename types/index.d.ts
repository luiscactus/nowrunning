/** A tool call in flight. */
export type Running = {
  id: string
  tool: string
  label: string
  isSub: boolean
  startedAt: number
}

/** A tool call that finished. */
export type Finished = {
  id: string
  tool: string
  label: string
  isSub: boolean
  isOk: boolean
  ms: number
}

/** The main turn: when it began, its counts, and how it ended. */
export type Turn = {
  startedAt: number
  endedAt: number | null
  tools: number
  errors: number
  outcome: string | null
}

/** Work that runs on in the background: a shell, an agent, a monitor, a workflow. */
export type Bg = {
  id: string
  kind: string
  label: string
  startedAt: number
  /** running, completed, failed or killed */
  status: string
  endedAt: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'now-running': {
      running: Shaped<Running[]>
      recent: Shaped<Finished[]>
      turn: Shaped<Turn | null>
      bg: Shaped<Bg[]>
      tick: number
    }
  }
}
