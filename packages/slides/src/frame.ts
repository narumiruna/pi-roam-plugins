import type { HttpResponse } from "@earendil-works/pi-roam/v1/server"
import { FRAME } from "./own.ts"

// This policy belongs only to the player response, never the surrounding Pi page.
const policy = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ")

// The port belongs to this document, not whichever URL the frame may later navigate to.
// Slidev expects storage even offline. An opaque sandbox gets a new, in-memory store per deck.
const bootstrap = `<!doctype html><meta charset="utf-8"><script>
(() => {
  if (parent === window) return;
  for (const name of ['localStorage', 'sessionStorage']) {
    const items = new Map();
    Object.defineProperty(window, name, {value: {
      get length() { return items.size },
      key: i => Array.from(items.keys())[i] ?? null,
      getItem: k => items.get(String(k)) ?? null,
      setItem: (k, v) => items.set(String(k), String(v)),
      removeItem: k => items.delete(String(k)),
      clear: () => items.clear(),
    }});
  }
  // A slide change shouldn't add a step to the enclosing session's Back button.
  history.pushState = history.replaceState.bind(history);
  const {port1, port2} = new MessageChannel();
  // The exported build has no dev controller. Treat Vue/Slidev metadata as optional:
  // a release changing these internals must not stop keyboard navigation or playback.
  function followSlides() {
    const app = document.getElementById('app')?.__vue_app__;
    const nav = app?._context?.provides?.['$$slidev-context']?.nav;
    if (!nav) return;
    function report() {
      const template = document.createElement('template');
      template.innerHTML = nav.currentSlideRoute?.meta?.slide?.noteHTML || '';
      port1.postMessage({
        page: nav.currentSlideNo,
        total: nav.total,
        notes: template.content.textContent.trim().slice(0, 20000),
      });
    }
    report();
    app.config.globalProperties.$router?.afterEach(report);
  }
  port1.onmessage = ({data}) => {
    if (typeof data !== 'string') return;
    port1.onmessage = ({data: key}) => {
      document.activeElement?.blur();
      for (const type of ['keydown', 'keyup']) {
        window.dispatchEvent(new KeyboardEvent(type, {key, bubbles: true}));
      }
    };
    document.open();
    const ready = new MutationObserver(() => {
      if (!document.querySelector('.slidev-page-active')) return;
      ready.disconnect();
      port1.postMessage('shown');
      followSlides();
    });
    ready.observe(document, {childList: true, subtree: true, attributes: true, attributeFilter: ['class']});
    document.write(data);
    document.close();
  };
  parent.postMessage(${JSON.stringify(FRAME)}, location.origin, [port2]);
})();
</script>`

export function player(framer?: string): HttpResponse {
  return {
    kind: "html",
    body: bootstrap,
    headers: {
      "Content-Security-Policy": `${policy}; frame-ancestors 'self'${framer ? ` ${framer}` : ""}`,
      ...(framer ? {} : { "X-Frame-Options": "SAMEORIGIN" }),
      "Referrer-Policy": "no-referrer",
    },
  }
}
