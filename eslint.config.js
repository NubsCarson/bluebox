import js from "@eslint/js";
import react from "@eslint-react/eslint-plugin";
import tailwind from "eslint-plugin-better-tailwindcss";
import boundaries from "eslint-plugin-boundaries";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import vibelang from "vibelang/eslint";
import { vibestackConfig } from "vibestack/eslint";

export default [
  ...vibestackConfig({
    root: import.meta.dirname,
    design: "packages/design-system",
    plugins: { js, tseslint, vibelang, react, reactHooks, boundaries, tailwind },
    commented: {},
    scheduled: {},
  }),
  {
    files: ["apps/console/src/**/*.{ts,tsx}"],
    rules: {
      "better-tailwindcss/no-unknown-classes": [
        "error",
        {
          ignore: [
            "window",
            "title-bar",
            "close",
            "resize",
            "title",
            "separator",
            "details-bar",
            "window-pane",
            "btn",
            "btn-default",
            "standard-dialog",
            "modal-dialog",
            "outer-border",
            "inner-border",
          ],
        },
      ],
    },
  },
];
