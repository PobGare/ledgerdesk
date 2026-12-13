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
const url = "http://127.0.0.1:" + (legacy ? 5209 : test ? 5208 : 5207);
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
  initdbFlags: ["--encoding=UTF8"],
  persistent: true,
  autoRehydrateSymlinks: true,
  authMethod: "scram-sha-256",
  onLog: (line) => {
    if (/FATAL|PANIC/.test(line)) console.error(line);
  },
});
if (!fs.existsSync(dir + "/PG_VERSION")) await pg.initialise();
await pg.start();
if (legacy) await (await import("./legacy.mjs")).fixture(pg);
const api = spawn("dotnet", ["bin/Release/net11.0/Ledgerdesk.dll"], {
  stdio: "inherit",
  env: {
    ...process.env,
    ASPNETCORE_ENVIRONMENT: "Development",
    ASPNETCORE_URLS: url,
    ADMIN_PASSWORD: admin,
    DATABASE:
      "Host=127.0.0.1;Port=" +
      port +
      ";Database=postgres;Username=postgres;Password=" +
      password,
    Logging__LogLevel__Default: "Warning",
    Logging__LogLevel__Microsoft__EntityFrameworkCore: "Critical",
  },
});
process.on("SIGINT", () => api.kill());
let testFinished = false;
api.on("exit", async () => {
  await pg.stop();
  if (test) {
    await fs.promises.rm(dir, {
      recursive: true,
      maxRetries: 12,
      retryDelay: 250,
    });
    fs.unlinkSync(key);
    fs.unlinkSync(adminKey);
    // Browser transports can keep Node alive on Windows after all children close.
    gracefulExit(testFinished ? Number(process.exitCode ?? 0) : 1);
  }
});
if (test) {
  try {
    for (let i = 0; i < 240; i++) {
      if (api.exitCode !== null) throw Error("API exited during startup");
      if ((await fetch(url + "/health").catch(() => null))?.ok) break;
      if (i === 239) throw Error("Startup timed out");
      await new Promise((r) => setTimeout(r, 250));
    }
    if (legacy) await (await import("./legacy.mjs")).verify(pg);
    else await (await import("./tests.mjs")).default(url, admin);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    testFinished = true;
    api.kill();
  }
}
