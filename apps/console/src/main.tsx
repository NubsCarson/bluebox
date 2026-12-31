import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { surroundings } from "./place.ts";
import { countVisits } from "./site/analytics.ts";
import { metaAt } from "./site/meta.ts";
import "./main.css";

const page = metaAt(window.location.pathname);
if (page !== undefined) {
  document.title = page.title;
}

surroundings.subscribe(() => {
  const here = surroundings.get();
  if (here.settled) countVisits(here.place, page?.index ?? false);
});

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
