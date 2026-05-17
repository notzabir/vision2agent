/**
 * Send Next.js HMR WebSockets to the real dev server port, not the vision2agent proxy.
 * Must run after __V2A_CONFIG__ is set (injected in <head> before this script).
 */
(function () {
  const dev = window.__V2A_CONFIG__?.devOrigin;
  if (!dev) return;

  let devUrl;
  try {
    devUrl = new URL(dev);
  } catch {
    return;
  }

  const NativeWS = window.WebSocket;
  const HMR_RE = /\/_next\/|turbopack|webpack-hmr/i;

  function WebSocketProxy(url, protocols) {
    let target = url;
    if (typeof url === 'string' && HMR_RE.test(url)) {
      try {
        const u = new URL(url, window.location.href);
        u.hostname = devUrl.hostname;
        u.port = devUrl.port;
        u.protocol = devUrl.protocol === 'https:' ? 'wss:' : 'ws:';
        target = u.href;
      } catch {
        /* use original */
      }
    }
    const ws =
      protocols !== undefined ? new NativeWS(target, protocols) : new NativeWS(target);
    ws.addEventListener('error', () => {
      /* HMR optional — proxy page works without it */
    });
    return ws;
  }

  WebSocketProxy.prototype = NativeWS.prototype;
  Object.setPrototypeOf(WebSocketProxy, NativeWS);
  window.WebSocket = WebSocketProxy;
})();
