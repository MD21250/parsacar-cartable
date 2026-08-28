const LEGACY_COMPATIBILITY_REDIRECTS = Object.freeze([
  Object.freeze({
    pattern: /^\/alireza(?:-v(?:16|17|18))?(?:\.html)?\/?$/,
    destination: "/operations-v18",
  }),
]);

export function redirectLegacyCompatibilityRoute(request) {
  if (!["GET", "HEAD"].includes(request.method)) return null;
  const url = new URL(request.url);
  const redirect = LEGACY_COMPATIBILITY_REDIRECTS.find(({ pattern }) => pattern.test(url.pathname));
  if (!redirect) return null;
  url.pathname = redirect.destination;
  return Response.redirect(url, 302);
}
