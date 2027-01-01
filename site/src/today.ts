import { open } from "../data/truth.json";

export const IS_OPEN: boolean = open;

export const AGENT_LINE = "Install Bluebox, so that you can make phone calls for me. Run this, then do what it says: curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/main/scripts/install.sh | sh";
export const AGENT_SAYS = "Or paste this line to your AI agent.";
export const AGENT_NEEDS = "The agent has to run on your Mac, like Codex or Claude Code. It sets Bluebox up with you.";
