import js from "@eslint/js";
import react from "@eslint-react/eslint-plugin";
import tailwind from "eslint-plugin-better-tailwindcss";
import boundaries from "eslint-plugin-boundaries";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import vibelang from "vibelang/eslint";
import { vibestackConfig } from "vibestack/eslint";

const WEBSITE = [
  "site/*.{mjs,ts}",
  "site/test/!(walk).test.ts",
  "site/src/!(House|Paper|Plain|fetched|pages|useHandset|walk).{ts,tsx}",
  "site/src/phone/!(Phone|canvas|player|pool|pour).{ts,tsx}",
  "site/src/rooms/call/!(Page|machine).{ts,tsx}",
  "site/src/rooms/dave/!(Page|director|sound|stage).{ts,tsx}",
  "site/src/rooms/pile/!(Page|pile|render).{ts,tsx}",
];

export default [
  ...vibestackConfig({
    root: import.meta.dirname,
    design: "packages/design-system",
    plugins: { js, tseslint, vibelang, react, reactHooks, boundaries, tailwind },
    commented: {},
    scheduled: {},
    ignores: ["site/src/glass/"],
    own: ["apps/**", "packages/**", ...WEBSITE],
  }),
];
