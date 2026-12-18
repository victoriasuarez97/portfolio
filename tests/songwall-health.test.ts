import assert from "node:assert/strict";
import test from "node:test";
import { createHealthHandler } from "../src/server/songwall-health.ts";

const secret = "test-only-cron-secret";
const request = (token = `Bearer ${secret}`, method = "GET") => new Request("https://portfolio.example/api/songwall-health", {
  method, headers: { Authorization: token },
});
const setup = (fetchRequest: typeof fetch, values: Record<string, string | undefined> = {}) => {
  const logs: string[] = [];
  const handler = createHealthHandler({
    env: (name) => ({ CRON_SECRET: secret, PUBLIC_SUPABASE_URL: "https://project.supabase.co/", PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", ...values })[name],
    fetch: fetchRequest, logFailure: (message) => { logs.push(message); },
  });
  return { handler, logs };
};

test("cron authorization fails closed before querying Supabase", async () => {
  let calls = 0;
  const { handler } = setup(async () => { calls++; return Response.json([]); });
  for (const token of ["", "Bearer wrong", "Basic test-only-cron-secret"]) {
    const response = await handler(request(token));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  assert.equal((await setup(fetch, { CRON_SECRET: undefined }).handler(request("Bearer undefined"))).status, 401);
  const unsupported = await handler(request(`Bearer ${secret}`, "POST"));
  assert.equal(unsupported.status, 405);
  assert.equal(unsupported.headers.get("Allow"), "GET");
  assert.equal(calls, 0);
});

test("each authorized request makes a bounded uncached real table read, including empty tables", async () => {
  let calls = 0;
  const { handler } = setup(async (url, options) => {
    calls++;
    assert.equal(String(url), "https://project.supabase.co/rest/v1/song_wall?select=id&visible=eq.true&limit=1");
    assert.equal(options?.cache, "no-store");
    assert.equal(options?.method, undefined);
    assert.ok(options?.signal);
    assert.equal(new Headers(options?.headers).get("apikey"), "sb_publishable_test");
    return Response.json(calls === 1 ? [{ id: "public-song" }] : []);
  });
  for (let i = 0; i < 2; i++) {
    const response = await handler(request());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(response.headers.get("Vercel-CDN-Cache-Control"), "no-store");
  }
  assert.equal(calls, 2);
});

test("upstream errors, timeouts, and malformed responses fail safely", async () => {
  for (const fetchRequest of [
    (async () => Response.json({ details: secret }, { status: 503 })) as typeof fetch,
    (async () => { throw new TypeError(secret); }) as typeof fetch,
    (async () => { throw new DOMException(secret, "TimeoutError"); }) as typeof fetch,
    (async () => Response.json({ invalid: true })) as typeof fetch,
    (async () => Response.json([{}])) as typeof fetch,
    (async () => Response.json([null])) as typeof fetch,
  ]) {
    const { handler, logs } = setup(fetchRequest);
    const response = await handler(request());
    assert.equal(response.status, 503);
    assert.equal(logs.length, 1);
    assert.doesNotMatch(await response.text() + logs.join(""), /test-only-cron-secret/);
  }
});

test("missing database configuration never queries an upstream", async () => {
  let calls = 0;
  const { handler } = setup(async () => { calls++; return Response.json([]); }, { PUBLIC_SUPABASE_URL: "" });
  assert.equal((await handler(request())).status, 503);
  assert.equal(calls, 0);
});
