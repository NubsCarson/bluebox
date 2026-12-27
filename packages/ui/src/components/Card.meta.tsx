import type { ComponentMeta } from "vibestack/stories";
import { Button } from "./Button.tsx";
import { CardFooter, type CardProps, CardTitle } from "./Card.tsx";

export const meta: ComponentMeta<CardProps> = {
  args: {
    children: (
      <>
        <CardTitle>Order 1042</CardTitle>
        <p>2 of 3 shipped</p>
        <CardFooter>
          <Button>Track</Button>
        </CardFooter>
      </>
    ),
  },
  examples: { AsChild: { asChild: true, children: <a href="#order-1042"><CardTitle>Order 1042</CardTitle></a> } },
};
