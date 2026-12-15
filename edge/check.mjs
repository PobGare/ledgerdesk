import { createHmac } from "node:crypto";
import worker from "./worker.mjs";
const origin = "https://ledgerdesk-workspace.onrender.com";
export async function proof(ip) {
  if (!ip) {
    const response = await fetch("https://ledgerdesk-visitor.9poblox.workers.dev/proof", { headers: { origin } });
    if (response.status !== 200 || response.headers.get("access-control-allow-origin") !== origin) throw Error("Worker unavailable");
    return response.text();
  }
  const request = new Request("https://example.test/proof", { headers: { origin, "CF-Connecting-IP": ip } });
  request.cf = {};
  return (await worker.fetch(request, process.env)).text();
}
const live = process.argv.includes("--live");
const api = live ? origin : "http://localhost:10000";
async function check(value, status, path="demo") {
  const response = await fetch(api+"/api/"+path, {
    method:"POST", headers: { origin:api, "Content-Type":"application/json", "X-Desk":"1",
      "X-Visitor":value, "X-Forwarded-For":"192.0.2.12", ...(live ? {} : {"CF-Connecting-IP":"192.0.2.12"}) },
    body:"{}", redirect:"manual", signal:AbortSignal.timeout(100000)
  });
  if(response.status!==status) throw Error(path+" expected "+status+" received "+response.status);
  console.log(path, status);
}
const token = await proof(live ? null : "2001:db8::1");
if (!/^v1\.\d{10}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token)) throw Error("Unexpected proof format");
await check("",403);
await check(token.slice(0,-1)+(token.endsWith("a")?"b":"a"),403,"DeMo/");
if (!live) {
  const old = "v1."+ (Math.floor(Date.now()/1000)-180)+"."+token.split(".")[2];
  await check(old+"."+createHmac("sha256", process.env.VISITOR_KEY).update(old).digest("hex"),403);
}
await check(token,200);
if (!live) {
  await check(await proof("2001:db8::5"),429);
  await check(await proof("2001:db8:0:1::1"),200);
}
