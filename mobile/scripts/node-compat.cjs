// Shim for Node < 20.18 (URL.parse missing). Remove once on Node 22 LTS.
if (typeof URL.parse !== 'function') {
  URL.parse = (url, base) => { try { return new URL(url, base); } catch { return null; } };
}
