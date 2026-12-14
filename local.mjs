import EmbeddedPostgres from "embedded-postgres";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { gracefulExit } from "exit-hook";
import { createServer } from "node:net";
const test = process.argv.includes("--test");
const legacy = test && process.argv.includes("--legacy");
const dir = test
  ? ".test-db-" + randomBytes(6).toString("hex")
  : ".workspace-db";
async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}
const port = test ? await availablePort() : 55492;
const url = "http://127.0.0.1:" + (test ? await availablePort() : 5207);
const key = dir + ".key";
if (!fs.existsSync(key))
  fs.writeFileSync(key, randomBytes(24).toString("hex"), { mode: 0o600 });
const password = fs.readFileSync(key, "utf8");
const adminKey = dir + ".admin.key";
if (!fs.existsSync(adminKey))
  fs.writeFileSync(adminKey, randomBytes(18).toString("hex"), { mode: 0o600 });
const admin = fs.readFileSync(adminKey, "utf8");
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: "postgres",
  password,
  port,
  postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
  initdbFlags: test ? ["--encoding=UTF8", "--no-sync"] : ["--encoding=UTF8"],
  persistent: true,
  autoRehydrateSymlinks: true,
  authMethod: "scram-sha-256",
  onLog: (line) => {
    if (/FATAL|PANIC/.test(line)) console.error(line);
  },
});
if (!fs.existsSync(dir + "/PG_VERSION")) await pg.initialise();
const runtimeKey = dir + ".runtime.key";
if (!fs.existsSync(runtimeKey))
  fs.writeFileSync(
    runtimeKey,
    JSON.stringify({
      app: randomBytes(24).toString("hex"),
      auth: randomBytes(24).toString("hex"),
      key: randomBytes(32).toString("base64"),
    }),
    { mode: 0o600 },
  );
const secrets = JSON.parse(fs.readFileSync(runtimeKey, "utf8"));
let database = "postgres";
const connection = (role, pass) =>
  `Host=127.0.0.1;Port=${port};Database=${database};Username=${role};Password=${pass}`;
const cleanEnv = { ...process.env };
for (const name of [
  "DATABASE",
  "AUTH_DATABASE",
  "ADMIN_PASSWORD",
  "MIGRATION_DATABASE",
  "KEY_ENCRYPTION",
  "TURNSTILE_SECRET",
  "RESEND_KEY",
  "ASPNETCORE_FORWARDEDHEADERS_ENABLED",
])
  delete cleanEnv[name];
const base = {
  ...cleanEnv,
  ASPNETCORE_ENVIRONMENT: "Development",
  ASPNETCORE_URLS: url,
  Logging__LogLevel__Default: "Warning",
  Logging__LogLevel__Microsoft__EntityFrameworkCore: "Critical",
};
const dll =
  (test && process.env.TEST_DLL) || "bin/Release/net11.0/Ledgerdesk.dll";
const run = (args, env) =>
  spawn("dotnet", [dll, ...args], {
    stdio: "inherit",
    env: { ...base, ...env },
  });
const closed = (child) => new Promise((resolve) => child.once("exit", resolve));
let api;
async function stop() {
  if (api && api.exitCode === null && !api.signalCode) {
    const wait = closed(api);
    api.kill();
    await wait;
  }
}
async function start(extra = {}) {
  await stop();
  api = run([], {
    DATABASE: connection("ledger_app", secrets.app),
    AUTH_DATABASE: connection("ledger_auth", secrets.auth),
    KEY_ENCRYPTION: secrets.key,
    LOCAL_TEST: "1",
    ...extra,
  });
  for (let i = 0; i < 400; i++) {
    if (api.exitCode !== null) throw Error("API exited during startup");
    if ((await fetch(url + "/health").catch(() => null))?.ok) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw Error("Startup timed out");
}
process.on("SIGINT", () => api?.kill());
await pg.start();
let passed = false;
try {
  const sql = pg.getPgClient("postgres", "127.0.0.1");
  await sql.connect();
  try {
    for (const [name, secret] of [
      ["ledger_app", secrets.app],
      ["ledger_auth", secrets.auth],
    ]) {
      if (!/^[a-f0-9]{48}$/.test(secret)) throw Error("Invalid local key");
      if (
        !(await sql.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [name]))
          .rowCount
      )
        await sql.query(`CREATE ROLE ${name} LOGIN PASSWORD '${secret}'`);
    }
  } finally {
    await sql.end();
  }
  if (legacy) await (await import("./legacy.mjs")).fixture(pg, admin);
  const migrate = async (extra = {}) => {
    const status = await closed(
      run(["--migrate"], {
        MIGRATION_DATABASE: connection("postgres", password),
        LEGACY_OWNER: legacy ? "legacy@example.test" : "admin@example.test",
        ADMIN_PASSWORD: admin,
        ...extra,
      }),
    );
    if (status !== 0) throw Error("Migration failed");
  };
  if (legacy) {
    if (process.argv.includes("--previous"))
      await migrate({ TEST_INTEGRITY: "1" });
    // Make an offline database copy, then restore it into a third database. Never upgrade the source.
    const ctl = pg.getPgClient("template1", "127.0.0.1");
    await ctl.connect();
    try {
      await ctl.query("CREATE DATABASE backup_copy TEMPLATE postgres");
      await ctl.query("CREATE DATABASE restored TEMPLATE backup_copy");
    } finally {
      await ctl.end();
    }
    database = "restored";
  }
  await migrate();
  if (legacy) await migrate();
  await start();
  if (!test) {
    console.log("Ledgerdesk ready at " + url);
    await closed(api);
  } else if (legacy)
    await (await import("./legacy.mjs")).verify(pg, url, admin);
  else {
    await (await import("./tests.mjs")).default(url, admin);
    if (process.argv.includes("--tenants"))
      await (
        await import("./tenants.mjs")
      ).default({ url, pg, port, secrets, start, stop, migrate });
  }
  passed = true;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await stop();
  await pg.stop();
  if (test) {
    await fs.promises.rm(dir, {
      recursive: true,
      maxRetries: 25,
      retryDelay: 250,
    });
    for (const file of [key, adminKey, runtimeKey]) fs.unlinkSync(file);
    gracefulExit(passed ? 0 : 1);
  }
}
