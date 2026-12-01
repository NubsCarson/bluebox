import { BLUEBOX_VERSION } from "@bluebox/core";
import { Card } from "@repo/ui";

export function App() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center gap-6 px-4 py-12 sm:px-6">
      <Card className="flex flex-col gap-3 p-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">Bluebox</h1>
          <span className="rounded-sm border border-border bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
            v{BLUEBOX_VERSION}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Local-first Voice OS and Agent Phone platform built on Vibestack and VibeLang.
        </p>
      </Card>
    </main>
  );
}
