# Bluebox in Your AI Agent

Somebody who has an iPhone and a Mac with an Apple chip and macOS 14.4 or newer pastes one line into the agent they already use. The agent installs Bluebox, leads them through five small steps, and from then on "call Luigi's and get me a table for 4" is enough. The rules behind this are in [`spec/core/agents.md`](../spec/core/agents.md), and the words that every agent gets are in [`skills/bluebox/SKILL.md`](../skills/bluebox/SKILL.md).

```text
Install Bluebox, so that you can make phone calls for me. Run this, then do what it says: curl -fsSL https://blueboxphone.com/install.sh | sh
```

The line connects the agent that ran it, and no other. In the same chat the agent goes on through its shell (`~/.local/bin/bluebox do <tool>`). From its next start on it has the tools themselves.

The hosted service is open since January 1, 2027, and real calls were made with it from the command line. What stands below about each agent was tried with a pretend service, a pretend Mac and a pretend phone line.

## Which Agents, and What Was Tried

"Walked" means: a real model in this agent, with an empty home folder, went from the install line to a call with its answer. "Connected" means: the real program of this agent read our settings or our package and saw the tools, but no model spoke. "Written" means: made after the documentation of its maker, and never opened in that agent.

| Agent | What was tried | On |
| --- | --- | --- |
| Codex 0.180 | Walked: five steps of set-up, a call to a restaurant, which of two Moms, what was said and agreed, a second call, deleting. While a call ran it looked once. | Jan 1, 2027 |
| Claude Code 2.1 | Connected: the plugin is installed from the marketplace file, and the 21 tools and the skill are there. Not walked, the account had no use left that week. | Jan 1, 2027 |
| Antigravity 1.6 | Connected: the package passes its strict check and is installed, and it lists the server from our settings. Not walked. | Jan 1, 2027 |
| OpenCode 2.4 | Connected: it reads the settings that we write, which are the same as its own `mcp add` writes. Not walked, its free models had no use left. | Jan 1, 2027 |
| Claude Desktop, Grok Build, Grok, Gemini CLI, OpenClaw, Hermes | Written. | |

Grok Build is the program that was called Cursor until November 30, 2026. It kept the folder names `.cursor` and `.cursor-plugin`. Grok is the one in the terminal (`grok`). It also reads the plugins and the settings of Claude Code by itself.

An agent that runs on a website, such as ChatGPT or Claude in the browser, runs on another computer and cannot use this Mac by itself. It needs [a link](../spec/core/link.md), and over a link nobody can call.

## The Packages

[`plugins/bluebox`](../plugins/bluebox) is one small folder for all of them: the words for the agent, the icon, and the way to the Bluebox that is installed. A package does not bring Bluebox itself. When it is not there yet, the words tell the agent to install it with the line above. Somebody who used the line needs no package.

| Agent | How to get the package |
| --- | --- |
| Claude Code | `/plugin install bluebox --marketplace NubsCarson/bluebox` |
| Codex | `codex plugin marketplace add NubsCarson/bluebox`, then `codex plugin add bluebox@bluebox` |
| Antigravity | `agy plugin install ~/.local/share/bluebox/current/plugins/bluebox` |
| Gemini CLI | `gemini extensions install ~/.local/share/bluebox/current/plugins/bluebox` |
| Grok Build | Customize, From GitHub Repository, `NubsCarson/bluebox`, Install |
| Grok | `grok mcp add bluebox -- ~/.local/bin/bluebox mcp --stdio --actor Grok`, or nothing at all when Claude Code has Bluebox |

## Settings by Hand

`~/.local/bin/bluebox apps` shows the agents on this computer, `~/.local/bin/bluebox apps connect codex` gives Bluebox to one of them, and `disconnect` takes it back. Only our own part of their settings is written. This is what it writes, with your own home folder in the path:

| Agent | File | Part |
| --- | --- | --- |
| Claude Code | asks `claude mcp add --scope user` | |
| Claude Desktop | `~/Library/Application Support/Claude/claude_desktop_config.json` | `mcpServers.bluebox` |
| Codex | `~/.codex/config.toml` | `[mcp_servers.bluebox]`, with 180 seconds for a tool |
| Grok Build | `~/.cursor/mcp.json` | `mcpServers.bluebox` |
| Grok | `~/.grok/config.toml` | `[mcp_servers.bluebox]`, with 180 seconds for a tool |
| Gemini CLI | `~/.gemini/settings.json` | `mcpServers.bluebox` |
| Antigravity | `~/.gemini/config/mcp_config.json` | `mcpServers.bluebox` |
| OpenCode | `~/.config/opencode/opencode.json` | `mcp.servers.bluebox`, type `local` |
| OpenClaw | `~/.openclaw/openclaw.json` | `mcp.servers.bluebox` |
| Hermes | `~/.hermes/config.yaml` | `mcp_servers.bluebox` |

The command is always `<your home folder>/.local/bin/bluebox mcp --stdio`. Settings that Bluebox cannot read, for example JSON with comments, stay as they are, and it says so.

## Stop It, or Take It Off

Say "stop Bluebox for now" or "take Bluebox off this Mac" to your agent, or run it yourself:

| Line | What happens |
| --- | --- |
| `~/.local/bin/bluebox quit` | Bluebox sleeps and picks up nothing. It wakes up when you or an agent ask it for something. Nothing is deleted. |
| `~/.local/bin/bluebox uninstall` | Deletes nothing. It says what would go and what stays. |
| `~/.local/bin/bluebox uninstall --yes` | Takes the calls with every word, the saved names and numbers, the settings, the key of this Mac, the program itself, and its part in the settings of every agent. It cannot be undone. |

It says "gone" only when nothing of it is awake or left. What stays is not on this Mac or not its own: your account with the plan and your copied voice ([end them on your account page](https://app.blueboxphone.com/account)), the sound part BlackHole of another maker, the Mac app, and a plugin that an agent holds itself.

## What Your Agent May Ask You

- **Its own permission.** Some agents ask before they run a command or use a tool that does something. That is their own window. Bluebox itself asks nothing more: your request is the yes.
- **Codex in its sandbox** has no network and may not write into your home folder. It asks once to run the install line, and once for `~/.local/bin/bluebox do`.

## On the Day of a Release

The install line takes what is on the **main** branch in that minute, and so do the packages for Claude Code and Codex. So:

1. Before the merge, on a Mac and on Linux: `bash scripts/try-install.sh`. It installs the folder as it stands into an empty home, looks whether an agent can go on from there, calls nobody and cleans up. After the push once more with `--branch <branch>`, which takes what GitHub gives out.
2. The hosted service is open, and its page `/mac/` signs a Mac in.
3. Raise `version` in `package.json`, in the five manifests of `plugins/bluebox`, and nowhere else. A test compares them. Without a new number nobody who has the package gets the new one.
4. Take "(planned)" and "not open yet" out of the README and the docs: `grep -n "(planned)\|not open yet" README.md docs/*.md` shows where they stand. The pages of the service, the Mac app and the program need no change: they ask the service whether the plan is for sale.
5. Merge to main. From this moment on strangers get it.
6. At once: `bash scripts/try-install.sh --released`. It does the same with the line from the internet. When it does not say GOOD, take the merge back.
7. `https://blueboxphone.com/SKILL.md` gives the same words as `skills/bluebox/SKILL.md`.
8. `"open": true` and `"pricesConfirmed": true` in `site/data/truth.json`, and "planned" out of every price that `grep -rn "planned" site/src site/content site/data/facts.json site/test` shows. `site/check.mjs` names what is left. Then build, check and publish the website. From then on `/get` and `/how` show the line above, and no page says "not open yet" any more.
9. Only then tell people.

To try a branch before the merge, without a stranger seeing it: `bash scripts/try-install.sh --branch <branch>`, when the branch is on GitHub. It uses an empty home and cleans up. Somebody who wants to keep that version on their own Mac runs:

```sh
curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/<branch>/scripts/install.sh | BLUEBOX_SOURCE=https://codeload.github.com/NubsCarson/bluebox/tar.gz/refs/heads/<branch> sh
```

The next run of the line without `BLUEBOX_SOURCE` brings that Mac back to the main branch.
