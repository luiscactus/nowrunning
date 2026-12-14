# now-running

A Claude Code mod that shows, at a glance, what Claude is doing right now and what is running in the background.

- **A line above the prompt**: what is running this second (tool, what it's doing, how long), plus a second line for background work (shells, agents, monitors, workflows) with their timers.
- **A "Now" pane** beside the chat: this turn's progress, what is running now, the background tasks, and the recent tool calls with ✓ / ✗ and their durations. Reopen it with `/now`.
- **The status line**: the same in one line of text, with colored dots.
- **`/now text`**: the pane's content as plain text in the chat, anywhere.

Colors: 🔵 blue = running now · 🟡 yellow = in the background · 🟢 green = done · 🔴 red = failed or stopped.

## Where it works

| | Terminal (`claude`) | Desktop app | Remote Control (`claude remote-control`, used from the Claude app) |
| --- | --- | --- | --- |
| Line above the prompt | Yes | Yes | No: the app doesn't show it |
| Now pane | Yes | Yes | No: `/now` answers in the chat as text instead |
| Status line | Yes | Not checked | No: the app doesn't show it |
| `/now` | Opens the pane | Opens the pane | Prints the same content as text |
| `/now text` | Prints as text | Prints as text | Prints as text |
| Summary line under each answer | No (the live line covers it) | No | Yes |

**Remote Control has no live view.** In a Remote Control session the Claude app (phone, browser or desktop) doesn't draw a mod's line above the prompt, its panes or its status line, so nothing from this mod updates there by itself. Cloud sessions on claude.ai do draw them. The mod still keeps track of everything in the background, and in Remote Control it gives you two things instead:

- **A summary line under each of Claude's answers**, for example `🟢 done in 1m02s · 9 tools · 🔴 1 failed · 🟡 1 in background: shell npm run dev 3m10s`. Terminal, desktop app and cloud sessions don't get it.
- **`/now`**, whenever you want to see where things stand: it answers in the chat with this turn, what is running now, the background tasks with their timers, and the recent tool calls with ✓ / ✗ and how long each took.

That may change when the app adds support for mods.

## Windows

On Windows the mod uses symbols that the default PowerShell font has: ♦ for background, √ for done, × for failed, └ for a subagent's calls (instead of ◆ ✓ ✗ ↳). If the colored dots in the status line (🔵 🟡 🟢 🔴) show as empty boxes, run PowerShell inside Windows Terminal, which can draw emoji.

## Install

At the prompt of a terminal session:

```
/plugin install now-running --marketplace luiscactus/nowrunning
```

Answer `y` to add the marketplace, then pick the user scope so it loads in every session.

From a shell:

```bash
claude plugin install now-running --marketplace luiscactus/nowrunning
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `luiscactus/nowrunning`, then Add plugin.

## Update

From a shell, then restart Claude Code (and any `claude remote-control` windows):

```bash
claude plugin marketplace update now-running
```

```bash
claude plugin update now-running@now-running
```
