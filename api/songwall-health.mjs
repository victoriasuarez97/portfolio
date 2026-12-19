import { createHealthHandler } from "../src/server/songwall-health.mjs";

// Native ESM avoids a compiled .js entry retaining imports to missing .ts sources.
export default {
  fetch: createHealthHandler({ env: (name) => process.env[name], fetch, logFailure: (message) => console.error(message) }),
};
