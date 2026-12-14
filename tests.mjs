import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
export default async function run(url, password) {
  let cookie = "",
    n = 0;
  async function call(path, body, code = 200, method = body ? "POST" : "GET") {
    const res = await fetch(url + "/api/" + path, {
      method,
      headers: { cookie, "Content-Type": "application/json", "X-Desk": "1" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    assert.equal(res.status, code, path + " " + text.slice(0, 180));
    n++;
    cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return text ? JSON.parse(text) : null;
  }
  const admin = { email: "admin@example.test", password };
  await call("overview", undefined, 401);
  await call("session", undefined, 204);
  const anon = await fetch(url + "/api/clients");
  assert.equal(anon.headers.get("x-content-type-options"), "nosniff");
  assert.match(anon.headers.get("content-security-policy"), /frame-ancestors/);
  assert.equal(anon.headers.get("cache-control"), "no-store");
  assert.equal(
    (await fetch(url + "/api/demo", { method: "POST" })).status,
    400,
  );
  await call("login", { ...admin, password: "invalid" }, 401);
  await call("login", admin);
  assert.ok(cookie.startsWith("ledgerdesk.v3="));
  assert.equal((await call("me")).user.role, "Owner");
  const swagger = await fetch(url + "/swagger/v1/swagger.json", {
    headers: { cookie },
  });
  assert.equal(swagger.status, 404);
  const member = {
    email: "staff@example.test",
    role: "Member",
    name: "Staff",
    current: password,
    password,
  };
  await call("accounts", member);
  await call("accounts", member, 409);
  assert.ok(!(await call("accounts")).some((a) => "hash" in a));
  const client = {
    name: "Private Co",
    email: "demo@example.test",
    status: "Active",
  };
  await call("clients", { ...client, email: "invalid" }, 400);
  let c = (await call("clients", client)).id;
  let p = (
    await call("projects", {
      clientId: c,
      name: "Website",
      status: "Planned",
      priority: "High",
    })
  ).id;
  const task = {
    name: "Portfolio",
    status: "In Progress",
    projectId: p,
    priority: "Medium",
    labels: "Design, QA",
    assigneeId: 1,
  };
  await call("tasks", { ...task, projectId: 99999 }, 400);
  let t = (await call("tasks", task)).id;
  assert.equal((await call("tasks?q=folio&status=In%20Progress")).count, 1);
  assert.equal((await call("tasks?page=2")).items.length, 10);
  await call("tasks?page=0", undefined, 400);
  await call("tasks/" + t, { ...task, status: "Completed" }, 200, "PUT");
  assert.equal((await call("projects/" + p)).row.done, 1);
  await call("tasks/" + t, task, 409, "PUT");
  const bill = {
    clientId: c,
    projectId: p,
    issue: "2025-01-01",
    due: "2025-02-01",
    status: "Draft",
    items: [
      { description: "Design", quantity: 2, price: 100.25 },
      { description: "Test", quantity: 1, price: 30 },
    ],
    discount: 10.5,
    tax: 5,
  };
  await call("invoices", { ...bill, discount: -1 }, 400);
  await call("invoices", { ...bill, clientId: 1 }, 400);
  const path = "invoices/" + (await call("invoices", bill)).id;
  let data = await call(path);
  assert.equal(data.record.total, 231);
  const pay = { amount: 50, id: randomUUID(), version: 0 };
  await call(path + "/payments", pay, 400);
  await call(path, { ...bill, status: "Sent" }, 200, "PUT");
  assert.equal((await call(path)).row.status, "Overdue");
  await call(path, bill, 409, "PUT");
  await call(path, { ...bill, version: 1 }, 400, "PUT");
  await call(path + "/payments", { ...pay, amount: 232, version: 1 }, 400);
  let before = await call("overview");
  await call(path + "/payments", { ...pay, version: 1 });
  await call(path + "/payments", { ...pay, version: 2 }, 409);
  await call(path + "/void?version=2", {}, 400);
  await call(path + "/payments", { amount: 181, version: 2, id: randomUUID() });
  assert.equal((await call(path)).row.status, "Paid");
  assert.equal((await call("overview")).revenue, before.revenue + 231);
  assert.equal((await call("clients/" + c)).totals.paid, 231);
  const other =
    "invoices/" +
    (await call("invoices", { ...bill, status: "Sent", due: "2030-01-01" })).id;
  await call(other + "/void?version=0", {});
  assert.equal((await call(other)).row.status, "Void");
  await call(other + "/payments", pay, 409);
  const concurrent = await Promise.all(
    ["First", "Second"].map((contact) =>
      fetch(url + "/api/clients/" + c, {
        method: "PUT",
        headers: { cookie, "Content-Type": "application/json", "X-Desk": "1" },
        body: JSON.stringify({ ...client, contact, version: 0 }),
      }),
    ),
  );
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
  await call("clients/" + c + "?version=1", undefined, 409, "DELETE");
  assert.ok((await call("activity?q=Recorded")).count >= 2);
  await call("tasks/" + t + "?version=1", undefined, 200, "DELETE");
  await call("logout", {});
  await call("me", undefined, 401);
  await call("login", member);
  await call("accounts", member, 403);
  await call("accounts", undefined, 403);
  await call("invoices", bill, 403);
  await call("projects/" + p + "?version=0", undefined, 403, "DELETE");
  await call(
    "profile",
    { name: "Staff", current: password, password: password + "x" },
    200,
    "PUT",
  );
  await call("logout", {});
  await call("login", member, 401);
  await call("login", admin);
  const staff = (await call("accounts")).find((x) => x.email === member.email);
  await call(
    "accounts/" + staff.id,
    { role: "Viewer", current: password },
    200,
    "PUT",
  );
  await call("login", { ...member, password: password + "x" });
  await call("clients", client, 403);
  await call("logout", {});
  await call("demo", {});
  assert.equal((await call("search?q=Private")).clients.length, 0);
  await call("clients/" + c, undefined, 404);
  await call("clients", client, 403);
  await call("accounts", undefined, 403);
  await call("projects/" + p + "?version=0", undefined, 403, "DELETE");
  const samples = [];
  for (let i = 0; i < 12; i++) {
    let start = performance.now();
    await call("overview");
    samples.push(performance.now() - start);
  }
  console.log(
    n,
    "API checks passed, median warm overview ms",
    (samples.sort((a, b) => a - b)[5] + samples[6]) / 2,
  );
  if (process.argv.includes("--browser"))
    await (await import("./browser.mjs")).check(url, password);
}
