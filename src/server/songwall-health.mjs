// @ts-check
/**
 * @param {{
 *   env: (name: string) => string | undefined,
 *   fetch: typeof fetch,
 *   logFailure: (message: string) => void
 * }} dependencies
 * @returns {(request: Request) => Promise<Response>}
 */
export const createHealthHandler = ({ env, fetch: fetchRequest, logFailure }) =>
  async (request) => {
    /** @param {number} status @param {boolean} ok @param {Record<string, string>} [extra] */
    const reply = (status, ok, extra = {}) => Response.json({ ok }, {
      status,
      headers: { "Cache-Control": "no-store", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store", ...extra },
    });
    const secret = env("CRON_SECRET");
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return reply(401, false);
    if (request.method !== "GET") return reply(405, false, { Allow: "GET" });

    try {
      // Reuse the wall's public REST configuration and RLS; no privileged key or writes.
      const url = (env("PUBLIC_SUPABASE_URL") ?? "").replace(/\/$/, "");
      const key = env("PUBLIC_SUPABASE_PUBLISHABLE_KEY");
      if (!url || !key) throw new Error();
      const response = await fetchRequest(`${url}/rest/v1/song_wall?select=id&visible=eq.true&limit=1`, {
        headers: { apikey: key }, cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error();
      const rows = await response.json();
      if (!Array.isArray(rows) || !rows.every((row) => typeof row === "object" && row !== null && typeof row.id === "string")) throw new Error();
      return reply(200, true);
    } catch {
      logFailure("Song wall health check failed: database unavailable or configuration invalid.");
      return reply(503, false);
    }
  };
