import { href } from "./place.ts";
import { IS_OPEN } from "./today.ts";

export const Go = ({ small }: { readonly small?: boolean }) => (
  <a className={small ? "bb-go bb-go-small" : "bb-go"} href={href("/get")}>
    {IS_OPEN ? "Get Bluebox" : "Get in line"}
  </a>
);
