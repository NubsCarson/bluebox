import type { ComponentMeta } from "vibestack/stories";
import type { SelectProps } from "./Select.tsx";

export const meta: ComponentMeta<SelectProps> = {
  args: { "aria-label": "Size", children: <><option>Small</option><option>Large</option></> },
};
