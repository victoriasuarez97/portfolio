import { createHealthHandler } from "../src/server/songwall-health.ts";

// Native Vercel function; the Astro portfolio remains statically generated.
export default {
  fetch: createHealthHandler({ env: (name) => process.env[name], fetch, logFailure: (message) => console.error(message) }),
};
