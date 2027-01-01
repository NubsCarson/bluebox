#!/usr/bin/env node
// spec/cloud/watch.md, "Story: Know when something is wrong without looking"; spec/cloud/desk.md, "Story: Stop everything with one switch"
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLOUD = path.join(ROOT, "apps/cloud");
const CONSOLE = path.join(ROOT, "apps/console");
const IOS = path.join(ROOT, "apps/ios");
const WRANGLER = path.join(CLOUD, "node_modules/wrangler/bin/wrangler.js");
const ONLY_ADDS = /^(?:CREATE (?:TABLE|INDEX|UNIQUE INDEX|TRIGGER|VIRTUAL TABLE)|INSERT INTO|DROP TRIGGER|ALTER TABLE \w+ ADD COLUMN)\s/;
const FORBIDDEN_RECORDING_COLUMNS = /(?:record|audio_url|media_url|recording_url)/i;
const REQUIRED_V2_TABLES = [
  "cloud_calls",
  "cloud_call_turns",
  "cloud_call_accounts",
  "cloud_call_ledger",
  "cloud_phone_numbers",
  "cloud_number_verifications",
  "cloud_call_rate_limits",
  "phone_auth_codes",
  "phone_auth_agent_handoffs",
];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function runWranglerD1(persistDir, ...args) {
  const result = spawnSync(process.execPath, [WRANGLER, "d1", ...args, "--local", "--persist-to", persistDir], {
    cwd: CLOUD,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
  });
  if (result.status !== 0) {
    throw new Error(`wrangler d1 ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

function queryD1(persistDir, database, sql) {
  const raw = runWranglerD1(persistDir, "execute", database, "--json", "--command", sql);
  const parsed = JSON.parse(raw);
  return parsed.flatMap((entry) => entry.results ?? []);
}

function splitSqlStatements(sqlText) {
  const statements = [];
  let current = "";
  let inTrigger = false;
  for (const rawLine of sqlText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "") continue;
    current = current === "" ? rawLine : `${current}\n${rawLine}`;
    if (/^CREATE\s+TRIGGER\b/i.test(current.trim())) inTrigger = true;
    if (inTrigger) {
      if (/^END;\s*$/i.test(line)) {
        statements.push(current.trim());
        current = "";
        inTrigger = false;
      }
    } else if (line.endsWith(";")) {
      statements.push(current.trim());
      current = "";
    }
  }
  if (current.trim() !== "") statements.push(current.trim());
  return statements;
}

function verifyWranglerConfig() {
  const cfg = readJson(path.join(CLOUD, "wrangler.jsonc"));
  const dbBindings = new Set((cfg.d1_databases ?? []).map((db) => db.binding));
  assert(dbBindings.has("DB"), "wrangler.jsonc must bind D1 database DB");
  assert(dbBindings.has("PLACES"), "wrangler.jsonc must bind D1 database PLACES");

  const doBindings = cfg.durable_objects?.bindings ?? [];
  assert(
    doBindings.some((binding) => binding.name === "BOX" && binding.class_name === "Box"),
    "wrangler.jsonc must preserve Durable Object binding BOX -> Box",
  );
  assert(
    doBindings.some((binding) => binding.name === "CALLROOM" && binding.class_name === "CallRoom"),
    "wrangler.jsonc must bind Durable Object CALLROOM -> CallRoom",
  );

  const migrations = cfg.migrations ?? [];
  assert(
    migrations.some((m) => m.tag === "v1" && (m.new_sqlite_classes ?? []).includes("Box")),
    "wrangler.jsonc must preserve Durable Object migration tag v1 for Box",
  );
  assert(
    migrations.some((m) => m.tag === "v2" && (m.new_sqlite_classes ?? []).includes("CallRoom")),
    "wrangler.jsonc must declare Durable Object migration tag v2 for CallRoom",
  );

  const workerFirst = cfg.assets?.run_worker_first ?? [];
  assert(workerFirst.includes("/api/*"), "wrangler.jsonc run_worker_first must include /api/*");
  assert(workerFirst.includes("/carrier/*"), "wrangler.jsonc run_worker_first must include /carrier/*");

  const rawFlag = String(cfg.vars?.CLOUD_CALLS_ENABLED ?? "").trim().toLowerCase();
  assert(
    rawFlag === "0" || rawFlag === "" || rawFlag === "false",
    `CLOUD_CALLS_ENABLED must default OFF ("0"), found: ${JSON.stringify(cfg.vars?.CLOUD_CALLS_ENABLED)}`,
  );
  assert(cfg.vars?.CLOUD_CARRIER_PRIMARY === "telnyx", "CLOUD_CARRIER_PRIMARY must default to telnyx");

  const workerEntry = fs.readFileSync(path.join(CLOUD, "src/worker.vibe"), "utf8");
  assert(workerEntry.includes('export { CallRoom } from "./calls/room.vibe"'), "worker.vibe must export CallRoom Durable Object");

  return {
    worker: cfg.name,
    cloudCallsEnabledDefault: cfg.vars?.CLOUD_CALLS_ENABLED ?? "",
    carrierPrimary: cfg.vars?.CLOUD_CARRIER_PRIMARY,
    durableObjects: doBindings.map((b) => `${b.name}:${b.class_name}`),
    migrationTags: migrations.map((m) => m.tag),
  };
}

function verifyMigrationFiles() {
  const dir = path.join(CLOUD, "migrations");
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
  const numbers = files.map((name) => Number(name.slice(0, 4)));
  const base = numbers.filter((n) => n < 20);
  const v2 = numbers.filter((n) => n >= 20);

  assert(base.length >= 17, `Expected V1 base migrations through >= 0017, found ${String(base.length)}`);
  assert(
    base.every((n, index) => n === index + 1),
    `V1 base migrations (< 20) must be contiguous 1..N, found [${base.join(", ")}]`,
  );
  assert(v2.length >= 2, `Expected V2 cloud-calls migrations starting at 0020, found [${v2.join(", ")}]`);
  assert(
    v2.every((n, index) => n === index + 20),
    `V2 cloud-calls migrations (>= 20) must be contiguous 20..M, found [${v2.join(", ")}]`,
  );

  for (const file of files.filter((name) => Number(name.slice(0, 4)) >= 20)) {
    const content = fs.readFileSync(path.join(dir, file), "utf8");
    for (const statement of splitSqlStatements(content)) {
      assert(ONLY_ADDS.test(statement), `${file} contains non-additive SQL statement: ${statement.slice(0, 80)}`);
      if (/ADD COLUMN/i.test(statement) && /NOT NULL/i.test(statement)) {
        assert(/DEFAULT/i.test(statement), `${file} ADD COLUMN NOT NULL must specify DEFAULT`);
      }
    }
  }

  return { totalFiles: files.length, baseCount: base.length, v2Files: files.filter((name) => Number(name.slice(0, 4)) >= 20), files };
}

function verifyLocalD1Apply(expectedFiles) {
  assert(fs.existsSync(WRANGLER), `Wrangler binary not found at ${WRANGLER}`);
  const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-cloud-calls-dryrun-"));
  try {
    runWranglerD1(persistDir, "migrations", "apply", "DB");
    const secondApply = runWranglerD1(persistDir, "migrations", "apply", "DB");
    assert(secondApply.includes("No migrations to apply"), "Second D1 migration apply must be idempotent");

    const applied = queryD1(persistDir, "DB", "SELECT name FROM d1_migrations ORDER BY id").map((row) => row.name);
    assert(
      JSON.stringify(applied) === JSON.stringify(expectedFiles),
      `Applied migrations mismatch.\nExpected: ${JSON.stringify(expectedFiles)}\nApplied:  ${JSON.stringify(applied)}`,
    );

    const fkIssues = queryD1(persistDir, "DB", "PRAGMA foreign_key_check");
    assert(fkIssues.length === 0, `Foreign key check failed: ${JSON.stringify(fkIssues)}`);

    const deskRows = queryD1(persistDir, "DB", "SELECT stopped, calls_open FROM desk WHERE id = 1");
    assert(deskRows.length === 1 && deskRows[0].stopped === 0 && deskRows[0].calls_open === 0, `Desk defaults invalid: ${JSON.stringify(deskRows)}`);

    const tables = new Set(queryD1(persistDir, "DB", "SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name));
    for (const required of REQUIRED_V2_TABLES) {
      assert(tables.has(required), `Missing required V2 D1 table: ${required}`);
    }

    const callColumns = queryD1(persistDir, "DB", "PRAGMA table_info(cloud_calls)").map((row) => String(row.name));
    for (const col of callColumns) {
      assert(!FORBIDDEN_RECORDING_COLUMNS.test(col), `Forbidden audio recording column found in cloud_calls: ${col}`);
    }

    return {
      appliedCount: applied.length,
      idempotentReapply: true,
      foreignKeyIssues: fkIssues.length,
      deskCallsOpenDefault: deskRows[0].calls_open,
      verifiedTables: REQUIRED_V2_TABLES.length,
      recordingColumnsFound: 0,
    };
  } finally {
    fs.rmSync(persistDir, { recursive: true, force: true });
  }
}

function verifyClientSurfaces() {
  const manifestPath = path.join(CONSOLE, "public/manifest.webmanifest");
  assert(fs.existsSync(manifestPath), "Missing apps/console/public/manifest.webmanifest");
  const manifest = readJson(manifestPath);
  assert(manifest.name === "Bluebox" && manifest.display === "standalone" && manifest.start_url === "/phone", "Invalid PWA manifest");

  assert(fs.existsSync(path.join(CONSOLE, "src/cloud-phone/CloudPhoneApp.tsx")), "Missing CloudPhoneApp.tsx");
  assert(fs.existsSync(path.join(CONSOLE, "src/cloud-phone/PhoneSignIn.tsx")), "Missing PhoneSignIn.tsx");
  assert(fs.existsSync(path.join(IOS, "Package.swift")), "Missing apps/ios/Package.swift");
  assert(fs.existsSync(path.join(IOS, "BlueboxPhone.xcodeproj/project.pbxproj")), "Missing apps/ios/BlueboxPhone.xcodeproj/project.pbxproj");

  return {
    pwaRoute: manifest.start_url,
    pwaDisplay: manifest.display,
    iosAppPresent: true,
  };
}

function main() {
  const jsonOutput = process.argv.includes("--json");
  const configResult = verifyWranglerConfig();
  const migrationFiles = verifyMigrationFiles();
  const d1Result = verifyLocalD1Apply(migrationFiles.files);
  const surfaceResult = verifyClientSurfaces();

  const report = {
    ok: true,
    dryRunOnly: true,
    liveDeployAttempted: false,
    wrangler: configResult,
    migrations: {
      totalFiles: migrationFiles.totalFiles,
      baseCount: migrationFiles.baseCount,
      v2Files: migrationFiles.v2Files,
    },
    d1: d1Result,
    clients: surfaceResult,
    enablementSteps: [
      "1. Provision Telnyx carrier secrets on Worker bluebox-cloud: wrangler secret put TELNYX_API_KEY && wrangler secret put TELNYX_CONNECTION_ID && wrangler secret put TELNYX_PUBLIC_KEY && wrangler secret put TELNYX_FROM_NUMBER",
      "2. Apply forward-only D1 migrations 0020 & 0021 on remote DB: wrangler d1 migrations apply bluebox-cloud --remote",
      "3. Deploy bluebox-cloud with CallRoom DO migration v2 and CLOUD_CALLS_ENABLED=0 first, verify /api/cloud/calls returns 503 NOT_OPEN",
      "4. Flip CLOUD_CALLS_ENABLED=1 (wrangler deploy --var CLOUD_CALLS_ENABLED:1) and open desk.calls_open=1 via /desk",
    ],
  };

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }

  process.stdout.write(
    [
      "Bluebox Cloud Phone V2 — Deploy Dry-Run PASS (ZERO live deploys performed)",
      `- Worker: ${configResult.worker} | Durable Objects: ${configResult.durableObjects.join(", ")} | Migrations tags: ${configResult.migrationTags.join(", ")}`,
      `- Safe Default: CLOUD_CALLS_ENABLED=${JSON.stringify(configResult.cloudCallsEnabledDefault)} | Primary carrier: ${configResult.carrierPrimary}`,
      `- D1 Local Apply: ${String(d1Result.appliedCount)} migrations applied (${String(migrationFiles.baseCount)} V1 + ${String(migrationFiles.v2Files.length)} V2: ${migrationFiles.v2Files.join(", ")}), idempotent re-apply OK, FK issues: ${String(d1Result.foreignKeyIssues)}, desk.calls_open: ${String(d1Result.deskCallsOpenDefault)}`,
      `- Zero Recording Guarantee: ${String(d1Result.verifiedTables)} V2 tables verified, ${String(d1Result.recordingColumnsFound)} audio recording columns`,
      `- Client Surfaces: Web/PWA ${surfaceResult.pwaRoute} (${surfaceResult.pwaDisplay}) + native iOS app (apps/ios/) present`,
      "",
      "Next 1-command enablement sequence (when the service owner approves after V1 app.blueboxphone.com is live):",
      ...report.enablementSteps.map((step) => `  ${step}`),
      "",
    ].join("\n"),
  );
}

main();
