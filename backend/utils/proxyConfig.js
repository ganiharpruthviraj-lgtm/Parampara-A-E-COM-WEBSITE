'use strict';

/**
 * Verified Proxy Topology Configuration Helper (Step 24 · Phase 6)
 *
 * Verified PARAMPARA deployment paths:
 *   1. Local development / tests: direct socket -> 0 hops (trust proxy = false).
 *   2. Direct Render API (primary path via window.GLOBAL_API_BASE):
 *        Client -> Render managed ingress (Cloudflare/Render) -> Express = 1 trusted hop.
 *   3. Vercel rewrite fallback (/api/:path* -> Render in vercel.json):
 *        Client -> Vercel Edge -> Render ingress -> Express = 2 hops (set TRUST_PROXY_HOPS=2 if exclusively behind Vercel).
 *
 * Never returns boolean `true`, which would allow arbitrary X-Forwarded-For spoofing.
 */

function resolveTrustProxyConfig(env = process.env) {
  const raw = env && env.TRUST_PROXY_HOPS !== undefined ? String(env.TRUST_PROXY_HOPS).trim() : '';

  if (raw !== '') {
    // Reject unsafe boolean 'true'
    if (raw.toLowerCase() === 'true') {
      return { setting: 1, hops: 1, mode: 'clamped_from_unsafe_true' };
    }
    if (raw.toLowerCase() === 'false' || raw === '0') {
      return { setting: false, hops: 0, mode: 'explicit_disabled' };
    }
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 5) {
      return { setting: parsed, hops: parsed, mode: 'explicit_hops' };
    }
  }

  // Render automatically injects RENDER=true on deployed web services
  const isRender = env && (env.RENDER === 'true' || Boolean(env.RENDER_SERVICE_ID));
  if (isRender || (env && env.NODE_ENV === 'production')) {
    return { setting: 1, hops: 1, mode: isRender ? 'render_default_1_hop' : 'production_default_1_hop' };
  }

  return { setting: false, hops: 0, mode: 'local_direct_disabled' };
}

module.exports = { resolveTrustProxyConfig };
