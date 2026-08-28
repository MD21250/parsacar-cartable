// Binding contract generated from wrangler.release.jsonc.
interface __BaseEnv_Env {
  BUCKET: R2Bucket;
  DB: D1Database;
  LOGIN_RATE_LIMITER: RateLimit;
  AI: Ai;
  ASSETS: Fetcher;
}
declare namespace Cloudflare {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface Env extends __BaseEnv_Env {}
}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface Env extends __BaseEnv_Env {}
