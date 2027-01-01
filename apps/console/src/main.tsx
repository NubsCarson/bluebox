import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { placeForNow, surroundings } from "./place.ts";
import { countVisits } from "./site/analytics.ts";
import { NOT_FOUND, metaAt } from "./site/meta.ts";
import "./main.css";

const page = metaAt(window.location.pathname);
document.title = (page ?? NOT_FOUND).title;

surroundings.subscribe(() => {
  const here = surroundings.get();
  if (here.settled) countVisits(here.place, page?.index ?? false);
});

const rootElement = document.getElementById("root");
if (rootElement) {
  const app = (
    <StrictMode>
      <App />
    </StrictMode>
  );
  if (rootElement.hasChildNodes() && placeForNow() === "PublicSite") hydrateRoot(rootElement, app);
  else createRoot(rootElement).render(app);
}
