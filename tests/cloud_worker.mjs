import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
export async function load(specifier, context, nextLoad) {
  if (specifier === "cloudflare:workers") return {format:"module",source:"export class DurableObject {}; export class WorkerEntrypoint {}",shortCircuit:true};
  return nextLoad(specifier, context);
}
export async function resolve(specifier,context,nextResolve) {
  if (specifier === "cloudflare:workers") return {url:specifier, shortCircuit:true};
  return nextResolve(specifier,context);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const worker=(await import("../cloud/worker.mjs")).default;
  const site="https://wearcast.jade17164.workers.dev";
  const headers={Origin:site,Cookie:"wc_session=fixture","X-Wearcast-Account":"fixture"};
  let forwarded;
  const env={WEARCAST:{getByName:()=>({fetch:async req=>{forwarded=req;return new Response("ok")}})}};
  const marker = await worker.fetch(new Request(site+"/lp/quality",{method:"HEAD"}),env);
  assert.equal(marker.headers.get("X-Wearcast-Hosting"),"cloud");
  assert.equal(forwarded,undefined);
  assert.equal((await worker.fetch(new Request(site+"/auth?type=signup"),env)).status,200);
  assert.equal((await worker.fetch(new Request("https://508ticket.com",{headers}),env)).status,404);
  const send=(url,more={})=>worker.fetch(new Request(url,{method:"POST",headers:{...headers,...more},body:"{}"}),env);
  assert.equal((await send(site+"/api/recommend")).status,200);
  assert.equal(await forwarded.text(),"{}");
  assert.equal(new URL(forwarded.url).host,"container");
  assert.equal(forwarded.headers.has("Authorization"),false);
  assert.equal(forwarded.headers.get("Cookie"),"wc_session=fixture");
  assert.equal(forwarded.headers.get("X-Wearcast-Account"),"fixture");
  assert.equal((await send(site+"/api/try-on/key")).status,403);
  assert.equal((await send(site+"/api/try-on",{Origin:"https://508ticket.com"})).status,403);
  assert.equal((await send(site+"/api/try-on",{"Content-Length":"99999999"})).status,413);
  console.log("PASS public signup routing, session forwarding, request body, origin and server-managed key");
}
