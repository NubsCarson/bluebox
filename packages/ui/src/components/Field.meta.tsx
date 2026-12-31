import { expect, userEvent, within } from "storybook/test";
import type { ComponentMeta } from "vibestack/stories";
import type { FieldControl, FieldProps } from "./Field.tsx";
import { Input } from "./Input.tsx";

const children = (control: FieldControl) => <Input {...control} />;

export const meta: ComponentMeta<FieldProps> = {
  args: { label: "Quantity", hint: "At most 12", children },
  examples: { Empty: { hint: "", children } },
  play: {
    Default: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByText("Quantity"));
      await userEvent.keyboard("12");
      const input = canvas.getByRole<HTMLInputElement>("textbox", { name: "Quantity" });
      await expect(input.value).toBe("12");
      await expect(canvas.getByText("At most 12").id).toBe(input.getAttribute("aria-describedby"));
    },
  },
};
