# now-running

A Claude Code mod that shows, at a glance, what Claude is doing right now and what is running in the background.

- **A line above the prompt**: what is running this second (tool, what it's doing, how long), plus a second line for background work (shells, agents, monitors, workflows) with their timers.
- **A "Now" pane** beside the chat: this turn's progress, what is running now, the background tasks, and the recent tool calls with ✓ / ✗ and their durations. Reopen it with `/now`.
- **The status line**: the same in one line of text, with colored dots.

Colors: 🔵 blue = running now · 🟡 yellow = in the background · 🟢 green = done · 🔴 red = failed or stopped.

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
