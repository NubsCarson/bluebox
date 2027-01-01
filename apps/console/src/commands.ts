// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import { INSTALL_LINE } from "@bluebox/core";

export { INSTALL_LINE };
export const OWN_BLUEBOX = "~/.local/bin/bluebox";
export const AGENT_LINE = `Install Bluebox, so that you can make phone calls for me. Run this, then do what it says: ${INSTALL_LINE}`;
export const START_LINE = `${OWN_BLUEBOX} serve`;
export const CONSOLE_LINE = `${OWN_BLUEBOX} console`;
export const KEY_LINE = `${OWN_BLUEBOX} key add`;
