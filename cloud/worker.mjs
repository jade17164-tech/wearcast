import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

const PUBLIC_ORIGIN = "https://wearcast.jade17164.workers.dev";
const MAX_BODY = 18 * 1024 * 1024;

// Only the container's internal HTTP intercept is bound to this entrypoint.
export class AccountBridge extends WorkerEntrypoint {
  async fetch(request) {
    if (request.method !== "POST" || request.url !== "http://wearcast-db.internal/batch")
      return new Response(null, {status:404});
    const batch = await request.json();
    const statements = batch.map(([sql, args]) => {
      const statement = this.env.ACCOUNTS.prepare(sql);
      const values = args.map(value => Array.isArray(value) ? Uint8Array.from(value) : value);
      return values.length ? statement.bind(...values) : statement;
    });
    const results = await this.env.ACCOUNTS.batch(statements);
    return Response.json(results.map(result => result.results));
  }
}

export class Wearcast extends DurableObject {
  async startServer() {
    const container = this.ctx.container;
    if (!container.running) {
      await container.interceptOutboundHttp("wearcast-db.internal", this.ctx.exports.AccountBridge);
      const env = { WEARCAST_PUBLIC_ORIGIN: PUBLIC_ORIGIN, WEARCAST_ACCOUNTS_STORE: "d1" };
      for (const key of ["OPENAI_API_KEY", ...["GOOGLE","KAKAO","NAVER"].flatMap(name =>
        ["CLIENT_ID","CLIENT_SECRET"].map(suffix => `WEARCAST_${name}_${suffix}`))]) {
        if (this.env[key]) env[key] = this.env[key];
      }
      container.start({
        image: container.images.base, instance: "basic", enableInternet: true,
        env
      });
    }
    await container.setInactivityTimeout(600_000);
    const port = container.getTcpPort(8080);
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const res = await port.fetch("http://container/health", {signal:AbortSignal.timeout(1000)});
        await res.body?.cancel();
        if (res.ok) return port;
      } catch { /* Readiness is retried while Python starts. */ }
      await scheduler.wait(200);
    }
    throw new Error("웨어캐스트 서버 시작 시간이 초과됐어요.");
  }

  async fetch(request) {
    this.starting ??= this.startServer().finally(() => { this.starting = null; });
    return (await this.starting).fetch(request);
  }
}

async function readBody(request) {
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_BODY)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader(), chunks = [];
  let length = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  if (!length || (declared !== null && length !== Number(declared))) return null;
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.origin !== PUBLIC_ORIGIN) return new Response(null, {status:404});
    if (request.method === "HEAD" && url.pathname === "/lp/quality") {
      return new Response(null, {headers:{"x-wearcast-hosting":"cloud",
        "content-type":"text/html; charset=utf-8", "cache-control":"no-store"}});
    }
    const headers = new Headers();
    for (const name of ["accept", "content-type", "cookie", "origin", "cf-connecting-ip",
      "x-wearcast-request", "x-wearcast-fit", "x-wearcast-account"]) {
      if (request.headers.has(name)) headers.set(name, request.headers.get(name));
    }
    let body;
    if (request.method === "POST") {
      if (headers.get("origin") !== PUBLIC_ORIGIN || url.pathname === "/api/try-on/key")
        return new Response(null, {status:403});
      body = await readBody(request);
      if (!body) return new Response(null, {status:413});
    } else if (request.method !== "GET") {
      return new Response(null, {status:405});
    }
    const instance = env.WEARCAST.getByName("wearcast-app");
    return instance.fetch(new Request("http://container" + url.pathname + url.search,
      {method:request.method, headers, body, signal:request.signal}));
  }
};
