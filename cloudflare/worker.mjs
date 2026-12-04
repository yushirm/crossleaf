import {
  ACTIVE_KEY, CONTENT_PATH, MAX_MANIFEST_BYTES, SHA256, decodeJson, objectKey, sha256Hex, validateRelease
} from '../prototype/release-format.mjs';

const jsonHeaders = {
  'Cache-Control': 'private, no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff'
};

function error(status, message, method, headers = {}) {
  return new Response(method === 'HEAD' ? null : JSON.stringify({ error: message }), {
    status,
    headers: { ...jsonHeaders, ...headers }
  });
}

function authorized(header, token) {
  if (header?.length !== 71 || !header.startsWith('Bearer ')) return false;
  let difference = 0;
  for (let i = 0; i < token.length; i++) difference |= header.charCodeAt(i + 7) ^ token.charCodeAt(i);
  return difference === 0;
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const method = request.method;
    if (pathname !== CONTENT_PATH && !pathname.startsWith(CONTENT_PATH + '/')) {
      return env.ASSETS.fetch(request);
    }
    const manifestRoute = pathname === CONTENT_PATH + '/manifest';
    const prefix = CONTENT_PATH + '/packs/';
    const hash = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : '';
    if (!manifestRoute && !SHA256.test(hash)) return error(404, 'Content route not found.', method);
    if (method !== 'GET' && method !== 'HEAD') {
      return error(405, 'Method not allowed.', method, { Allow: 'GET, HEAD' });
    }
    if (typeof env.CROSSLEAF_CONTENT_TOKEN !== 'string' || !SHA256.test(env.CROSSLEAF_CONTENT_TOKEN)) {
      return error(503, 'Remote content is unavailable.', method);
    }
    if (!authorized(request.headers.get('Authorization'), env.CROSSLEAF_CONTENT_TOKEN)) {
      return error(401, 'Access key required.', method, { 'WWW-Authenticate': 'Bearer realm="Crossleaf pilot"' });
    }
    try {
      const active = await env.RELEASES.get(ACTIVE_KEY);
      if (!active || active.size > MAX_MANIFEST_BYTES) throw new Error('Missing or oversized active release');
      const manifestBytes = await active.arrayBuffer();
      const packs = validateRelease(decodeJson(manifestBytes));
      if (manifestRoute) {
        return new Response(method === 'HEAD' ? null : manifestBytes, {
          headers: {
            ...jsonHeaders,
            'X-Crossleaf-Release': await sha256Hex(manifestBytes)
          }
        });
      }
      const entry = packs.find(pack => pack.sha256 === hash);
      if (!entry) return error(404, 'Pack is not in the active release.', method);
      const object = await env.RELEASES[method === 'HEAD' ? 'head' : 'get'](objectKey(entry));
      if (!object || object.size !== entry.bytes) throw new Error('Missing pack or unexpected size');
      return new Response(method === 'HEAD' ? null : object.body, {
        headers: { ...jsonHeaders, 'X-Crossleaf-Pack-Bytes': String(entry.bytes) }
      });
    } catch {
      return error(503, 'Remote content is unavailable.', method);
    }
  }
};
