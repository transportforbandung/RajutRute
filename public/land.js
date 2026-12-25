// Login popup landing page. Separate file, because the security headers forbid inline scripts.
if (new URLSearchParams(location.search).has('code') || new URLSearchParams(location.search).has('error')) {
  new BroadcastChannel('osm-api-auth-complete').postMessage(location.href);
  window.close();
}
