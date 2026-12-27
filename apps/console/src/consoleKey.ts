const STORAGE_KEY = "bluebox-console-key";

export function consoleHeaders(): Readonly<Record<string, string>> {
  const linkKey = new URLSearchParams(window.location.hash.slice(1)).get("key");
  if (linkKey) {
    window.localStorage.setItem(STORAGE_KEY, linkKey);
    window.history.replaceState(null, "", window.location.pathname);
  }
  return { "X-Bluebox-Console": window.localStorage.getItem(STORAGE_KEY) ?? "" };
}
