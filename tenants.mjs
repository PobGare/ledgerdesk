import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { createServer } from "node:http";

export default async function run({
  url,
  pg,
  port,
  secrets,
  start,
  stop,
  migrate,
}) {
  let checks = 0;
  const equal = (a, b) => {
    assert.deepEqual(a, b);
    checks++;
  };
  const sql = pg.getPgClient("postgres", "127.0.0.1");
  await sql.connect();
  const session = () => {
    let cookie = "";
    return async (
      path,
      body,
      status = 200,
      method = body ? "POST" : "GET",
      headers = {},
    ) => {
      const result = await fetch(url + "/api/" + path, {
        method,
        body: JSON.stringify(body),
        headers: {
          cookie,
          "X-Desk": "1",
          "Content-Type": "application/json",
          ...headers,
        },
      });
      const data = await result.json().catch(() => null);
      if (status !== null) {
        assert.equal(
          result.status,
          status,
          method + " " + path + " " + JSON.stringify(data)?.slice(0, 150),
        );
        checks++;
      }
      if (result.headers.has("set-cookie"))
        cookie = result.headers.get("set-cookie").split(";")[0];
      if (result.status === 429)
        assert.ok(Number(result.headers.get("retry-after")) > 0);
      return status === null ? result.status : data;
    };
  };
  const password = randomUUID();
  const signup = (name) => ({
    name,
    business: name + " Inc",
    email: name + "@example.test",
    password,
    confirm: password,
    role: "Viewer",
  });
  const a = session(),
    b = session(),
    d = session(),
    e = session(),
    guest = session();
  const client = {
    name: "Orchid secret",
    email: "contact@example.test",
    status: "Active",
  };
  try {
    await a("register", signup("Alpha"));
    await b("register", signup("Beta"));
    const A = await a("me"),
      B = await b("me");
    equal(A.user.role, "Owner");
    equal(A.workspace.id !== B.workspace.id, true);
    equal((await a("clients")).count, 0);
    await a("clients", client, 403, "POST", {
      Origin: "https://untrusted.example",
    });
    await a("clients", client, 400, "POST", { "X-Desk": "0" });
    await a("me", undefined, 401, "GET", { "X-Session": B.session });
    const cid = (await a("clients", { ...client, workspaceId: B.workspace.id }))
      .id;
    const other = (await b("clients", { ...client, name: "Maple" })).id;
    const project = {
      name: "Orchid project",
      clientId: cid,
      status: "Planned",
      priority: "High",
      team: [A.user.id],
    };
    const pid = (await a("projects", project)).id;
    const bid = (
      await b("projects", {
        ...project,
        name: "Maple",
        clientId: other,
        team: [],
      })
    ).id;
    const task = {
      name: "Orchid job",
      projectId: pid,
      priority: "High",
      assigneeId: A.user.id,
      status: "Backlog",
      labels: "Urgent",
    };
    const tid = (await a("tasks", task)).id;
    const bill = {
      clientId: cid,
      projectId: pid,
      issue: "2025-01-01",
      due: "2027-02-01",
      status: "Sent",
      items: [{ description: "Orchid invoice", quantity: 1, price: 100 }],
    };
    const iid = (await a("invoices", bill)).id;
    const bInvoice = (
      await b("invoices", { ...bill, clientId: other, projectId: bid })
    ).id;
    equal(
      (await b("invoices/" + bInvoice)).record.name,
      (await a("invoices/" + iid)).record.name,
    );
    const pay = { amount: 10, id: randomUUID(), version: 0 };
    await a("invoices/" + iid + "/payments", pay);
    await b("invoices/" + iid + "/payments", pay, 404);
    await b("invoices/" + iid + "/void?version=0", {}, 404);
    await b("tasks/" + tid + "/move", { status: "Completed" }, 404, "PUT");
    for (const [kind, id, input] of [
      ["clients", cid, client],
      ["projects", pid, project],
      ["tasks", tid, task],
      ["invoices", iid, bill],
    ]) {
      equal(
        (await b(kind)).items.some((item) => item.id === id),
        false,
      );
      equal((await b(kind + "?q=Orchid")).count, 0);
      await b(kind + "/" + id, undefined, 404);
      await b(kind + "/" + id, input, 404, "PUT");
      await b(kind + "/" + id + "?version=0", undefined, 404, "DELETE");
      equal((await b("activity?kind=" + kind + "&id=" + id)).count, 0);
      equal((await b("search?q=Orchid"))[kind].length, 0);
    }
    equal((await b("overview")).revenue, 0);
    equal((await a("overview")).revenue, 10);
    equal(
      (await b("options")).accounts.map((x) => x.id),
      [B.user.id],
    );
    equal((await b("accounts")).length, 1);
    equal((await b("invoices?project=" + pid)).count, 0);
    equal((await b("tasks?parent=" + pid)).count, 0);
    equal((await b("projects?parent=" + cid)).count, 0);
    await b("projects", { ...project, team: [] }, 400);
    await b("projects", { ...project, clientId: other }, 400);
    await b("tasks", task, 400);
    await b("tasks", { ...task, projectId: bid }, 400);
    await b("invoices", bill, 400);
    await b("invoices", { ...bill, clientId: other }, 400);
    await b(
      "accounts/" + A.user.id,
      { role: "Member", current: password },
      404,
      "PUT",
    );
    const moves = await Promise.all(
      ["To Do", "Completed"].map((status) =>
        a("tasks/" + tid + "/move", { status, version: 0 }, null, "PUT"),
      ),
    );
    equal(moves.sort(), [200, 409]);
    await Promise.all(Array.from({ length: 5 }, () => a("invoices", bill)));
    equal(new Set((await a("invoices")).items.map((x) => x.name)).size, 6);
    const duplicates = await Promise.all(
      [1, 2].map(() =>
        a(
          "invoices/" + iid + "/payments",
          { ...pay, version: 1, id: "33333333-3333-3333-3333-333333333333" },
          null,
        ),
      ),
    );
    equal(duplicates.sort(), [200, 409]);
    equal((await a("invoices/" + iid)).record.paid, 20);
    await guest("demo", {});
    await d("trial", {});
    await e("trial", {});
    const D = await d("me"),
      E = await e("me");
    equal(D.workspace.kind, "Demo");
    equal(D.workspace.id !== E.workspace.id, true);
    equal((await d("invoices")).count, 72);
    equal((await d("clients")).count, 14);
    const dc = (await d("clients", client)).id;
    for (const u of [a, b, e, guest]) await u("clients/" + dc, undefined, 404);
    await d("clients/" + cid, undefined, 404);
    await d("accounts", signup("No"), 403);
    await d("workspace/delete", {}, 403);
    await d("workspace/transfer/1", {}, 403);
    await d(
      "business",
      { name: "Private demo", address: "", email: client.email },
      200,
      "PUT",
    );
    equal((await e("me")).business.name, "Forma Studio");
    await guest("business", {}, 403, "PUT");
    await guest("invoices", bill, 403);
    await guest("clients", client, 403);
    await guest("profile", {}, 403, "PUT");
    console.log(checks, "isolation and concurrency checks");

    const runtime = new Client({
      host: "127.0.0.1",
      port,
      database: "postgres",
      user: "ledger_app",
      password: secrets.app,
    });
    await runtime.connect();
    try {
      const cap = async (id) =>
        (
          await sql.query(
            'SELECT "Capability" FROM "Workspaces" WHERE "Id"=$1',
            [id],
          )
        ).rows[0].Capability;
      for (const table of [
        "Clients",
        "Projects",
        "Tasks",
        "Accounts",
        "Identities",
        "Invoices",
        "Payments",
        "Item",
        "Businesses",
        "AccountProject",
        "JobLabel",
        "Logs",
        "Label",
        "Workspaces",
      ]) {
        equal(
          (await runtime.query('SELECT * FROM "' + table + '"')).rowCount,
          0,
        );
      }
      await assert.rejects(
        runtime.query('ALTER TABLE "Clients" DISABLE ROW LEVEL SECURITY'),
        { code: "42501" },
      );
      await assert.rejects(runtime.query("SELECT * FROM keyring"), {
        code: "42501",
      });
      await assert.rejects(
        runtime.query("SELECT * FROM public.lookup_login($1)", [A.user.email]),
        { code: "42501" },
      );
      await assert.rejects(runtime.query('DELETE FROM showcase."Clients"'), {
        code: "42501",
      });
      for (const w of [A, B, A, B]) {
        await runtime.query("BEGIN");
        await runtime.query("SELECT set_config('desk.cap',$1,true)", [
          await cap(w.workspace.id),
        ]);
        equal(
          (await runtime.query('SELECT "Id" FROM "Clients"')).rows.map(
            (x) => x.Id,
          ),
          [w === A ? cid : other],
        );
        equal(
          (
            await runtime.query('DELETE FROM "Clients" WHERE "Id"=$1', [
              w === A ? other : cid,
            ])
          ).rowCount,
          0,
        );
        equal(
          (
            await runtime.query(
              'SELECT sum("Amount")::int AS n FROM "Payments" JOIN "Invoices" ON "Invoices"."Id"="InvoiceId"',
            )
          ).rows[0].n,
          w === A ? 20 : null,
        );
        await runtime.query("COMMIT");
        equal((await runtime.query('SELECT * FROM "Clients"')).rowCount, 0);
      }
      for (const [query, code] of [
        [
          `UPDATE "Clients" SET "WorkspaceId"='${B.workspace.id}',"Id"="Id"+1000`,
          "42501",
        ],
        ['UPDATE "Projects" SET "ClientId"=' + other, "23503"],
        ['UPDATE "Tasks" SET "ProjectId"=' + bid, "23503"],
        ['UPDATE "Tasks" SET "AssigneeId"=' + B.user.id, "23503"],
        ['UPDATE "AccountProject" SET "TeamId"=' + B.user.id, "23503"],
        ['UPDATE "Item" SET "InvoiceId"=' + bInvoice, "23503"],
        ['UPDATE "Payments" SET "InvoiceId"=' + bInvoice, "23503"],
        ['UPDATE "Invoices" SET "Paid"="Total"+1', "23514"],
        [
          'UPDATE "JobLabel" SET "LabelsId"=' +
            (
              await sql.query(
                'SELECT "Id" FROM "Label" WHERE "WorkspaceId"=$1 LIMIT 1',
                [D.workspace.id],
              )
            ).rows[0].Id,
          "23503",
        ],
      ]) {
        await runtime.query("BEGIN");
        await runtime.query("SELECT set_config('desk.cap',$1,true)", [
          await cap(A.workspace.id),
        ]);
        await assert.rejects(runtime.query(query), { code });
        checks++;
        await runtime.query("ROLLBACK");
      }
    } finally {
      await runtime.end();
    }
    console.log(checks, "including raw RLS, reuse and constraints");
    await a("accounts", {
      ...signup("Carol"),
      role: "Admin",
      current: password,
    });
    const carol = session();
    await carol("login", signup("Carol"));
    const C = await carol("me");
    await carol(
      "accounts/" + A.user.id,
      { current: password, role: "Member" },
      403,
      "PUT",
    );
    await carol(
      "accounts/" + C.user.id,
      { current: password, role: "Owner" },
      403,
      "PUT",
    );
    await carol("workspace/delete", {}, 403);
    await carol("workspace/transfer/" + C.user.id, {}, 403);
    await a(
      "accounts/" + C.user.id,
      { role: "Admin", current: password, active: false },
      200,
      "PUT",
    );
    await carol("me", undefined, 401);
    await carol("login", signup("Carol"), 401);
    await a(
      "accounts/" + C.user.id,
      { role: "Admin", current: password },
      200,
      "PUT",
    );
    await carol("login", signup("Carol"));
    const confirm = { current: password, confirm: A.workspace.name };
    await a(
      "workspace/transfer/" + C.user.id,
      { ...confirm, current: "wrong" },
      400,
    );
    await a("workspace/transfer/" + C.user.id, confirm);
    await carol("me", undefined, 401);
    await carol("login", signup("Carol"));
    equal((await carol("me")).user.role, "Owner");
    await a("login", signup("Alpha"));
    equal((await a("me")).user.role, "Admin");
    const previous = session();
    await previous("login", signup("Beta"));
    await b(
      "profile",
      { name: "Beta", current: password, password: password + "x" },
      200,
      "PUT",
    );
    await previous("me", undefined, 401);
    const concurrent = await Promise.all(
      [session(), session()].map((user) =>
        user("register", signup("Shared"), null),
      ),
    );
    equal(concurrent.sort(), [200, 409]);
    await session()("register", signup("Shared"), 409);
    await session()("register", signup("sixth"), 429, "POST", {
      "X-Forwarded-For": "198.51.100.1",
    });
    for (let i = 0; i < 5; i++)
      await session()("login", { email: "Fail@example.test", password }, 401);
    await session()("login", { email: " FAIL@example.test ", password }, 429);
    await Promise.all(Array.from({ length: 14 }, () => d("clients", client)));
    equal(
      (
        await Promise.all([1, 2, 3].map(() => d("clients", client, null)))
      ).sort(),
      [200, 409, 409],
    );
    equal((await d("clients")).count, 30);
    await session()("trial", {});
    await session()("trial", {}, 429, "POST", {
      "X-Forwarded-For": "203.0.113.8",
    });
    await start();
    equal((await a("clients/" + cid)).record.name, client.name);
    equal((await b("me")).user.name, "Beta");
    equal((await d("clients")).count, 30);
    await a("logout", {});
    await a("login", signup("Alpha"));
    equal((await a("invoices/" + iid)).record.paid, 20);
    await sql.query(
      'UPDATE "Workspaces" SET "Expires"=now()-interval \'1 second\' WHERE "Id"=$1',
      [D.workspace.id],
    );
    await d("clients", undefined, 401);
    await d("clients", client, 401);
    const remaining = async () =>
      (
        await sql.query('SELECT * FROM "Workspaces" WHERE "Id"=$1', [
          D.workspace.id,
        ])
      ).rowCount;
    equal(await remaining(), 1);
    await start();
    for (let i = 0; i < 50 && (await remaining()); i++)
      await new Promise((r) => setTimeout(r, 100));
    equal(await remaining(), 0);
    for (const table of [
      "Clients",
      "Projects",
      "Tasks",
      "Accounts",
      "Identities",
      "Invoices",
      "Payments",
      "Item",
      "Businesses",
      "AccountProject",
      "JobLabel",
      "Logs",
      "Label",
    ]) {
      equal(
        (
          await sql.query(
            'SELECT * FROM "' + table + '" WHERE "WorkspaceId"=$1',
            [D.workspace.id],
          )
        ).rowCount,
        0,
      );
    }
    equal((await a("clients")).count, 1);
    equal((await e("clients")).count, 14);
    equal((await guest("clients")).count, 14);
    await carol("workspace/delete", confirm);
    await a("me", undefined, 401);
    await a("login", signup("Alpha"), 401);
    equal((await b("clients")).count, 1);
    console.log(
      checks,
      "including roles, limits, restarts, cleanup and deletion",
    );

    const verify = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const token = new URLSearchParams(body).get("response");
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          success: token !== "bad",
          action: token === "action" ? "register" : "trial",
          hostname: token === "host" ? "other" : "example.test",
        }),
      );
    });
    await new Promise((r) => verify.listen(0, "127.0.0.1", r));
    try {
      await sql.query("DELETE FROM attempts");
      await start({
        TURNSTILE_SECRET: "test",
        TURNSTILE_SITE: "test",
        TURNSTILE_HOST: "example.test",
        TEST_VERIFY: "http://127.0.0.1:" + verify.address().port,
        Limits__trial: "20",
        Limits__Demos: "3",
      });
      for (const token of ["bad", "action", "host", ""])
        await session()("trial", { token }, 400);
      await session()("trial", { token: "good" });
      await session()("trial", { token: "good" }, 429);
      await session()("trial", { token: "next" }, 409);
      equal((await guest("overview")).clients, 13);
    } finally {
      verify.close();
    }
    const messages = [];
    const sink = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      messages.push(
        Object.fromEntries(
          new URLSearchParams(JSON.parse(body).text.split("#").at(-1)),
        ),
      );
      res.end("{}");
    });
    await new Promise((r) => sink.listen(0, "127.0.0.1", r));
    try {
      await start({
        // Forwarded addresses must never create a fresh quota.
        Limits__guest: "1",
        RESEND_KEY: "test",
        MAIL_FROM: "studio@example.test",
        PUBLIC_ORIGIN: "https://example.test",
        TEST_MAIL: "http://127.0.0.1:" + sink.address().port,
      });
      const forward = (ip) => ({ "X-Forwarded-For": ip });
      await session()("demo", {}, 200, "POST", forward("192.0.2.8"));
      await session()(
        "demo",
        {},
        429,
        "POST",
        forward("198.51.100.17, 192.0.2.8"),
      );
      await session()("demo", {}, 429, "POST", forward("192.0.2.9"));
      const recovery = session();
      await recovery("recover", { email: B.user.email });
      equal(messages.length, 0);
      await e("verify", {}, 403);
      await b("verify", {});
      equal(messages.length, 1);
      const verify = messages.pop();
      await recovery("redeem", { ...verify, password: "wrong" }, 400);
      await recovery("redeem", { ...verify, password: password + "x" });
      equal((await b("me")).user.verified, true);
      await recovery("redeem", { ...verify, password: password + "x" }, 400);
      await recovery("recover", { email: B.user.email });
      const token = messages.pop();
      equal(token.purpose, "recover");
      await recovery("redeem", { ...token, password, confirm: password });
      await b("me", undefined, 401);
      await b("login", signup("Beta"));
      await b("accounts", { ...signup("Invited"), current: password });
      const invited = session();
      await invited("login", signup("Invited"), 401);
      const invitation = messages.pop();
      equal(invitation.purpose, "invite");
      await invited("redeem", { ...invitation, password, confirm: password });
      await invited("login", signup("Invited"));
      equal((await invited("me")).user.verified, true);
      equal((await invited("me")).workspace.id, B.workspace.id);
    } finally {
      sink.close();
    }
    console.log(checks, "tenant checks passed");
  } finally {
    await sql.end();
  }
}
