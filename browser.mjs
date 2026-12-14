import { chromium, firefox, webkit } from "playwright-core";
import assert from "node:assert/strict";
import fs from "node:fs";
export async function check(
  url,
  password,
  engines = [chromium, firefox, webkit],
) {
  for (const engine of engines) {
    const browser = await engine.launch(),
      name = engine.name();
    try {
      const p = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
      });
      p.setDefaultTimeout(30000);
      const errors = [];
      p.on("pageerror", (e) => {
        console.log(e.message);
        errors.push(e.message);
      });
      p.on("console", (m) => {
        if (m.type() === "error" && !m.text().includes("401"))
          console.log(m.text().slice(0, 200));
      });
      p.on("response", (r) => {
        if (r.status() >= 400 && r.status() !== 401) {
          errors.push(r.url());
          console.log(r.status(), r.url());
        }
      });
      const click = (s) => p.getByText(s, { exact: true }).first().click();
      const input = (s, v) => p.locator('[name="' + s + '"]').fill(v);
      const wait = (s) => p.locator(s).first().waitFor();
      await p.goto(url);
      const start = Date.now();
      await p.getByText("Explore demo").click();
      await wait(".recharts-area");
      console.log(name, "demo to chart ms", Date.now() - start);
      await p.waitForTimeout(1250);
      for (const w of [1440, 1280, 1024, 768, 430, 390, 375, 320, 1920]) {
        await p.setViewportSize({ width: w, height: 1000 });
        await p.waitForTimeout(140);
        if (name === "chromium" && [1440, 768, 390, 320].includes(w))
          await p.screenshot({ path: "docs/overview-" + w + ".png" });
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth),
          w,
        );
      }
      await p.keyboard.press("Control+k");
      await p.getByLabel("Global search").fill("Orbit Studio");
      await wait("mark");
      await p.keyboard.press("Enter");
      await p.waitForURL("**/clients/1");
      await p.getByText("Client details", { exact: true }).waitFor();
      await wait(".metrics");
      await p.locator('nav a[href="/clients"]').click();
      await p.waitForURL("**/clients");
      await wait(".content > .table");
      await p.getByLabel("Next", { exact: true }).click();
      await p.getByText(/Page 2/).waitFor();
      await p.getByLabel("Filter records").fill("Orbit");
      await p.locator("a.tr").filter({ hasText: "Orbit Studio" }).waitFor();
      await p.getByLabel("Filter by status").selectOption("Active");
      await p.getByTitle("Switch theme").click();
      await p.waitForFunction(
        () => document.documentElement.dataset.theme === "light",
      );
      assert.equal(
        await p.evaluate(() => document.documentElement.dataset.theme),
        "light",
      );
      await p.getByTitle("Switch theme").click();
      for (const path of [
        "clients",
        "projects",
        "tasks",
        "invoices",
        "analytics",
        "activity",
        "settings",
      ]) {
        await p.locator('nav a[href="/' + path + '"]').click();
        await p.waitForURL("**/" + path);
        await wait(
          path === "analytics"
            ? ".chart"
            : path === "settings"
              ? "article"
              : path === "activity"
                ? ".row"
                : "a.tr",
        );
        for (const w of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
          await p.setViewportSize({ width: w, height: 1000 });
          if (path === "analytics") await p.waitForTimeout(150);
          const width = await p.evaluate(
            () => document.documentElement.scrollWidth,
          );
          assert.equal(width, w, path + " " + w + " overflow " + width);
        }
      }
      await p.goto(url + "/invoices/1");
      const dl = p.waitForEvent("download");
      await click("PDF");
      const pdf = await dl;
      assert.equal(
        fs
          .readFileSync(await pdf.path())
          .subarray(0, 4)
          .toString(),
        "%PDF",
      );
      if (password) {
        await p.locator("header .profile").click();
        await click("Sign out");
        await input("email", "admin@example.test");
        await input("password", password);
        await click("Sign in");
        await wait(".metrics");
        await p.locator('nav a[href="/tasks"]').click();
        await click("New task");
        await input("name", "Browser " + name);
        await p.locator("[name=projectId]").selectOption({ index: 1 });
        await click("Save");
        await p.waitForURL(/\/tasks\/\d+$/);
        await wait("article h2");
        await p.locator('nav a[href="/tasks"]').click();
        await p.getByTitle("Board", { exact: true }).click();
        const card = p.locator(".card").filter({ hasText: "Browser " + name });
        const saved = () =>
          p.waitForResponse(
            (r) => r.url().endsWith("/move") && r.status() === 200,
          );
        const moved = saved();
        await card.locator("select").selectOption("To Do");
        await moved;
        await p.reload();
        await p
          .locator(".column")
          .nth(1)
          .getByText("Browser " + name)
          .waitFor();
        const from = p.locator(".column").first().locator(".grip").first(),
          to = p.locator(".column").nth(2).locator(".card").first();
        const title = await p
          .locator(".column")
          .first()
          .locator(".card a")
          .first()
          .innerText();
        const a = await from.boundingBox(),
          b = await to.boundingBox();
        await p.mouse.move(a.x + 7, a.y + 7);
        const dropped = saved();
        await p.mouse.down();
        await p.mouse.move(b.x + 20, b.y + 24, { steps: 20 });
        await p.waitForTimeout(200);
        await p.mouse.up();
        await dropped;
        await p.reload();
        await p
          .locator(".column")
          .nth(2)
          .getByText(title, { exact: true })
          .waitFor();
        assert.equal(
          await p
            .locator(".column")
            .nth(2)
            .locator(".card a")
            .first()
            .innerText(),
          title,
        );
        await p.locator('nav a[href="/invoices"]').click();
        await click("New invoice");
        await p.locator("[name=clientId]").selectOption({ index: 1 });
        await input("due", "2030-01-01");
        await p.getByLabel("Description").fill("Consulting");
        await p.getByLabel("Price").fill("150");
        await click("Save");
        await wait(".totals");
      }
      if (password) {
        const signOut = async () => {
          await p.locator("header .profile").click();
          await click("Sign out");
          await p.locator("[name=email]").waitFor();
        };
        await signOut();
        const widths = [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920];
        const responsive = async (stage) => {
          for (const w of widths) {
            await p.setViewportSize({ width: w, height: 1000 });
            assert.equal(
              await p.evaluate(() => document.documentElement.scrollWidth),
              w,
              stage + " " + w,
            );
            if (name === "chromium" && w === 390)
              await p.screenshot({ path: "docs/overview-" + stage + ".png" });
          }
        };
        await responsive("access");
        await click("Create demo account");
        await wait(".notice");
        await wait(".metrics");
        await responsive("temporary");
        const late = p.waitForRequest((r) => r.url().includes("q=Orbit"));
        await p.route("**/api/search?*", async (route) => {
          const response = await route.fetch();
          await new Promise((r) => setTimeout(r, 900));
          await route.fulfill({ response }).catch(() => {});
        });
        await p.keyboard.press("Control+k");
        await p.getByLabel("Global search").fill("Orbit");
        await late;
        await p.keyboard.press("Escape");
        await click("Create an account");
        await click("Sign out and register");
        await wait("[name=confirm]");
        await responsive("registration");
        await input("name", "Test Owner");
        await input("business", "Private " + name);
        await input("email", name + "@example.test");
        await input("password", password);
        await input("confirm", password);
        await click("Create account");
        await wait(".first");
        await responsive("onboarding");
        await p.locator('nav a[href="/analytics"]').click();
        await wait(".chart");
        const csvEvent = p.waitForEvent("download");
        await click("CSV");
        const csv = fs
          .readFileSync(await (await csvEvent).path(), "utf8")
          .trim()
          .split("\n");
        assert.equal(csv.length, 7);
        for (const line of csv.slice(1))
          assert.equal(
            line
              .split(",")
              .slice(1)
              .every((field) => Number(field) === 0),
            true,
          );
        await p.locator('nav a[href="/overview"]').click();
        await wait(".first");
        await p.waitForTimeout(1000);
        assert.ok(
          !(await p.locator("body").innerText()).includes("Orbit Studio"),
        );
        await click("Add your first client");
        await input("name", "First customer");
        await input("email", "sample@example.test");
        await click("Save");
        await p.waitForURL(/\/clients\/\d+$/);
        await p
          .locator("article h2")
          .filter({ hasText: "First customer" })
          .waitFor();
        await signOut();
        await input("email", name + "@example.test");
        await input("password", password);
        await click("Sign in");
        await wait(".metrics");
        await p.locator('nav a[href="/clients"]').click();
        await p.locator("a.tr").filter({ hasText: "First customer" }).waitFor();
      }
      assert.deepEqual(errors, []);
      console.log(name, "passed");
    } catch (e) {
      console.log(
        (
          await browser.contexts()[0].pages()[0].locator("body").innerText()
        ).slice(0, 450),
      );
      throw e;
    } finally {
      await browser.close();
    }
  }
}
if (process.argv[1].endsWith("browser.mjs"))
  await check("http://127.0.0.1:5207", null, [chromium]);
