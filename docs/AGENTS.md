# Bluebox in Your AI Agent

Somebody who has an iPhone and a Mac with an Apple chip and macOS 14.4 or newer pastes one line into the agent they already use. The agent installs Bluebox, leads them through five small steps, and from then on "call Luigi's and get me a table for 4" is enough. The rules behind this are in [`spec/core/agents.md`](../spec/core/agents.md), and the words that every agent gets are in [`skills/bluebox/SKILL.md`](../skills/bluebox/SKILL.md).

```text
Install Bluebox, so that you can make phone calls for me. Run this, then do what it says: curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/main/scripts/install.sh | sh
```

The line connects the agent that ran it, and no other. In the same chat the agent goes on through its shell (`~/.local/bin/bluebox do <tool>`). From its next start on it has the tools themselves.

The hosted service is open since January 1, 2027, and real calls were made with it from the command line. What stands below about each agent was tried with a pretend service, a pretend Mac and a pretend phone line.

## Every Agent, How It Gets Bluebox, and What Was Tried

There are two ways, and one of them is enough. Both only connect the agent: the program itself comes from [blueboxphone.com/get](https://blueboxphone.com/get).

- **With Bluebox:** `~/.local/bin/bluebox apps` shows the agents on this computer, and `~/.local/bin/bluebox apps connect codex` gives Bluebox to one of them. Who has only the Mac app writes `/Applications/Bluebox.app/Contents/Resources/bluebox` instead.
- **With the agent:** the package [`plugins/bluebox`](../plugins/bluebox), one small folder for all of them. It holds the words for the agent, the icon and the start of the installed program. It downloads nothing.

"Walked" means: a real model in this agent, with an empty home folder, went from the install line to a call with its answer. "Connected" means: the real program of this agent read our settings or our package and found Bluebox, but no model spoke. "Written" means: made after the documentation of its maker, and never opened in that agent.

| Agent | `apps connect` | The package | What was tried |
| --- | --- | --- | --- |
| Codex 0.180 | `codex` | `codex plugin marketplace add NubsCarson/bluebox`, then `codex plugin add bluebox@bluebox`. The ChatGPT app for the Mac reads the same. | Walked, Jan 1, 2027. The package connected, Jan 2: it starts Bluebox and sees 22 tools and the skill. Never looked at in the ChatGPT app. |
| Claude Code 2.1 | `claude-code` | `/plugin install bluebox --marketplace NubsCarson/bluebox` | Connected, Jan 2: the package is installed and starts Bluebox. Not walked. |
| Antigravity 1.6 | `antigravity` | `agy plugin install https://github.com/NubsCarson/bluebox/tree/main/plugins/bluebox` | Connected, Jan 2: the line works, the package passes its check, and its server and skill are listed. It was not seen starting Bluebox. |
| OpenCode 2.4 | `opencode` | none | Connected, Jan 1: it reads our settings. Not walked. |
| Claude Desktop | `claude` | `bluebox.mcpb` from the release, with a double-click | Written. The file fits the format of its maker. |
| VS Code with Copilot | `copilot` | "Chat: Open Customizations", Browse, Configure Marketplaces, Add Marketplace, `NubsCarson/bluebox`, then Bluebox, Install | Written |
| Copilot CLI | `copilot` | `copilot plugin marketplace add NubsCarson/bluebox`, then `copilot plugin install bluebox@bluebox` | Written |
| Cursor, now also Grok Build | `cursor` | Customize, From GitHub Repository, `NubsCarson/bluebox`, Install | Written |
| Grok in the terminal | `grok` | `grok plugin install NubsCarson/bluebox#plugins/bluebox --trust`, or nothing when Claude Code has Bluebox: it reads that, too | Written |
| Gemini CLI | `gemini` | `gemini extensions install https://github.com/NubsCarson/bluebox`, once a release has its archive | Written |
| Hermes | `hermes` | `hermes plugins install NubsCarson/bluebox/plugins/bluebox --enable` | Written |
| OpenClaw | `openclaw` | none | Written |
| Kimi Code | | `/plugins install https://github.com/NubsCarson/bluebox/tree/main/plugins/bluebox` | Written |
| Factory Droid | | `droid plugin marketplace add NubsCarson/bluebox`, then `droid plugin install bluebox@bluebox --scope user` | Written |
| Qwen Code | | `qwen extensions install NubsCarson/bluebox:bluebox` | Written |
| Kiro | | Powers, Add Custom Power, from a repository URL: `https://github.com/NubsCarson/bluebox/tree/main/plugins/bluebox` | Written |
| pi | | none needed: it reads `~/.agents/skills`, where `apps connect` puts a copy of the words | Written |

Any other agent on this Mac that knows MCP starts `<your home folder>/.local/bin/bluebox mcp --stdio`.

An agent that runs on a website or on a computer of its maker, such as ChatGPT or Claude in the browser, cannot use this Mac by itself. It needs [a link](../spec/core/link.md), and over a link nobody can call. Calls from there need the hosted address of Bluebox for agents, and that is not online yet. [`plugins/bluebox-chatgpt`](../plugins/bluebox-chatgpt) is prepared for that day. Nobody uploads it before.

## What `apps connect` Writes

`disconnect` takes it back. Only our own part of the settings is written. Settings that Bluebox cannot read, for example JSON with comments, stay as they are, and it says so.

| Agent | File | Part |
| --- | --- | --- |
| Claude Code | asks `claude mcp add --scope user` | |
| Claude Desktop | `~/Library/Application Support/Claude/claude_desktop_config.json` | `mcpServers.bluebox` |
| Codex | `~/.codex/config.toml` | `[mcp_servers.bluebox]`, with 180 seconds for a tool |
| VS Code with Copilot, Copilot CLI | `~/.copilot/mcp-config.json` | `mcpServers.bluebox`, type `stdio` |
| Cursor, now also Grok Build | `~/.cursor/mcp.json` | `mcpServers.bluebox` |
| Grok | `~/.grok/config.toml` | `[mcp_servers.bluebox]`, with 180 seconds for a tool |
| Gemini CLI | `~/.gemini/settings.json` | `mcpServers.bluebox` |
| Antigravity | `~/.gemini/config/mcp_config.json` | `mcpServers.bluebox` |
| OpenCode | `~/.config/opencode/opencode.json` | `mcp.servers.bluebox`, type `local` |
| OpenClaw | `~/.openclaw/openclaw.json` | `mcp.servers.bluebox` |
| Hermes | `~/.hermes/config.yaml` | `mcp_servers.bluebox` |

The words for the agent go into its own folder for skills, and once into `~/.agents/skills`, which Codex, pi and others share. That copy goes when the last agent is disconnected.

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
3. Raise `version` in `package.json`, in the manifests of `plugins/bluebox`, in `plugins/bluebox-desktop/manifest.json` and in `server.json`, and nowhere else. A test compares them. Without a new number nobody who has the package gets the new one. Then run `scripts/agent-packages.sh`. It packs the archive for Gemini CLI and `bluebox.mcpb`, publishes nothing, and says when `server.json` needs another number for the file.
4. Take "(planned)" and "not open yet" out of the README and the docs: `grep -n "(planned)\|not open yet" README.md docs/*.md` shows where they stand. The pages of the service, the Mac app and the program need no change: they ask the service whether the plan is for sale.
5. Merge to main. From this moment on strangers get it.
6. At once: `bash scripts/try-install.sh --released`. It does the same with the line from the internet. When it does not say GOOD, take the merge back.
7. `https://blueboxphone.com/SKILL.md` gives the same words as `skills/bluebox/SKILL.md`.
8. `"open": true` and `"pricesConfirmed": true` in `site/data/truth.json`, and "planned" out of every price that `grep -rn "planned" site/src site/content site/data/facts.json site/test` shows. `site/check.mjs` names what is left. Then build, check and publish the website. From then on `/get` and `/how` show the line above, and no page says "not open yet" any more.
9. One release on GitHub with the number of step 3 holds the Mac app and the two files of `scripts/agent-packages.sh`. Gemini CLI and the download of the app both take the release marked "Latest", so neither of them may be missing there.
10. Only then tell people.

To try a branch before the merge, without a stranger seeing it: `bash scripts/try-install.sh --branch <branch>`, when the branch is on GitHub. It uses an empty home and cleans up. Somebody who wants to keep that version on their own Mac runs:

```sh
curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/<branch>/scripts/install.sh | BLUEBOX_SOURCE=https://codeload.github.com/NubsCarson/bluebox/tar.gz/refs/heads/<branch> sh
```

The next run of the line without `BLUEBOX_SOURCE` brings that Mac back to the main branch.
