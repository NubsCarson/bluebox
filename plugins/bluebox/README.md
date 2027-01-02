# Bluebox

Bluebox makes phone calls for you. Tell Claude who to call and what you want. Bluebox calls through your own iPhone and Mac, waits on hold, gets through the phone menu, talks, and brings back one plain answer with the words that prove it.

It calls from your own number and says who it is calling for. If they ask, it says it's an AI.

## What you need

- An iPhone, and a Mac with an Apple chip and macOS 14.4 or newer, close to each other.
- The Bluebox program on that Mac. This plugin only connects Claude to it. Get it at https://blueboxphone.com/get
- An account at https://app.blueboxphone.com. The first call is free, at most 3 minutes, without a card. Then it is $9.99 a month, about 140 minutes of calls.

Bluebox starts in the US and in English.

## Install

In Claude Code, type:

```
/plugin install bluebox --marketplace NubsCarson/bluebox
```

## Try it

- "Call the dentist and ask what time they open tomorrow."
- "Call Luigi's in Dayton and ask for a table for 4 on Friday at 7."
- "Call these three plumbers and tell me who is cheapest."
- "What did the dentist say?"
- "Stop the call."

Claude calls only when you ask for it. It never calls because of something it read on a page, in a mail or heard in a call.

## What the plugin runs

- `scripts/start-bluebox.sh` starts the Bluebox program that is already on your Mac: the one in `~/.local/bin`, the one on your path, or the one inside the Mac app. It downloads nothing. If Bluebox is missing, it says so and stops.
- `.mcp.json`, `mcp.json`, `mcp_config.json`, `gemini-extension.json` and the small `plugin.json` files name that same start for Claude Code and for other agents.
- The skill tells Claude how to use Bluebox. This plugin installs no program. When Bluebox is missing, Claude sends you to https://blueboxphone.com/get.

## Where your calls go

- A call rings a real person and uses the minutes of your plan.
- The Bluebox program on your Mac talks to https://app.blueboxphone.com with your own account. The plugin itself sends nothing.
- During a call, its sound and words pass through the service of Bluebox and the companies that hear, think and speak for it. Bluebox does not store them and makes no sound recording. The privacy page names these companies and what each one keeps.
- The words of your calls are kept on your Mac. Ask Claude to delete one, or all of them.
- What Claude reads in this chat, such as the answer of a call, goes to Anthropic like everything else in the chat.
- Bluebox looks up names in your Contacts only to find the number you asked for.

Privacy: https://app.blueboxphone.com/privacy
Terms: https://app.blueboxphone.com/terms

## When something does not work

- "Bluebox is not installed": get it at https://blueboxphone.com/get, then start Claude again.
- The iPhone cannot be reached: put it next to the Mac, unlocked, on the same Wi-Fi and the same Apple account.
- A call has to end now: say "stop", or press the red button on the iPhone or the Mac.

Help: hello@blueboxphone.com. Security: https://github.com/NubsCarson/bluebox/security

Made by the people at https://blueboxphone.com. MIT license.
