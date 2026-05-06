# turnstile-helper

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![npm](https://img.shields.io/badge/npm-private-lightgrey)](#telepítés)
[![invisible](https://img.shields.io/badge/Invisible%20Turnstile-in%20~150%20lines-orange)](src/index.ts)

> **Invisible Cloudflare Turnstile** wrapper HTML-form-okhoz. Vanilla TypeScript, nulla framework-függőség, lazy script-load, Promise-wrapped `getToken()`. Kb. 150 sor.

## Miért kell

A Cloudflare Turnstile dokumentációja a látható checkbox-widgethez vezet. De ha **nincs** captcha-doboz a layoutban — pl. egy slim hírlevél-strip, egy inline lead-form, egy beágyazott regisztráció — akkor **invisible mode** kell: a widget `size: 'invisible'`, és programatikusan, submit pillanatában hívod a `turnstile.execute()`-ot. Ez ~80 sornyi script-loading + global-polling + render-args + Promise-wrap, amit minden CF-stack form-developer újraír. Ez a könyvtár pont ezt zárja be egyetlen `createTurnstile()` hívásba.

## Telepítés

A csomag `private: true` — npm-re nem publikáljuk. GitHub-ról közvetlenül használható:

```bash
# package.json:
"dependencies": {
  "@promnet/turnstile-helper": "github:csiber/turnstile-helper"
}
```

Vagy `git submodule` / `git clone` + path-import:

```bash
git clone https://github.com/csiber/turnstile-helper vendor/turnstile-helper
```

```ts
import { createTurnstile } from '../vendor/turnstile-helper/src/index.ts';
```

A forrás közvetlenül consumed — Astro / Vite / esbuild / wrangler egyaránt értelmezi a `src/index.ts`-t. Nincs build-step.

## API

```ts
export interface TurnstileHelperOpts {
  siteKey: string;             // Cloudflare Turnstile site-key (public)
  container: HTMLElement;      // Hová render-eli a (láthatatlan) widget-et
  language?: string;           // default 'auto'
  scriptUrl?: string;          // default Cloudflare CDN
  timeoutMs?: number;          // default 30 000 — getToken() timeout
}

export interface TurnstileHelperInstance {
  getToken(): Promise<string>;  // Lefuttatja az invisible-challenge-t, token-t ad
  reset(): void;                // Failed submit után — hogy a user újra próbálkozhasson
  destroy(): void;              // Widget-eltávolítás (a script betöltve marad)
}

export function createTurnstile(opts: TurnstileHelperOpts): Promise<TurnstileHelperInstance>;
```

## Példa

```html
<form id="contact-form">
  <input name="email" type="email" required />
  <button type="submit">Küldés</button>
</form>
<div id="captcha-host" style="display:none"></div>

<script type="module">
  import { createTurnstile } from '@promnet/turnstile-helper';

  const ts = await createTurnstile({
    siteKey: '0xAAAA...',
    container: document.getElementById('captcha-host'),
  });

  document.getElementById('contact-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = await ts.getToken();
    const r = await fetch('/api/contact', {
      method: 'POST',
      body: JSON.stringify({
        email: e.target.email.value,
        turnstile_token: token,
      }),
    });
    if (!r.ok) ts.reset();
  });
</script>
```

A backend-en ugyanúgy validálsz, mint a látható widget-nél: `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` `secret + response`. A Cloudflare-szempontból teljesen ugyanaz a flow — csak a widget láthatatlan.

## Hogyan működik

- **Lazy script-load**: a Turnstile `api.js` script csak akkor töltődik be, amikor `createTurnstile()`-t hívsz — ha az oldalon nincs form, nincs extra request. Ha 2 form egyszerre `createTurnstile()`-t hív, közös load-Promise-on osztoznak (egyetlen `<script>` tag).
- **Polling-fallback**: a `script.onload` néha hamarabb tüzel, mint ahogy a `window.turnstile` global ténylegesen elérhető lesz, ezért 10s-ig 50ms-enként polling-olunk a global-ra.
- **Invisible render**: `turnstile.render(container, { sitekey, size: 'invisible', callback, 'error-callback', 'timeout-callback' })` — a callback-ek a modul-szintű `pendingResolve` / `pendingReject`-be kötik a következő `getToken()` Promise-át.
- **Promise-wrapped execute**: minden `getToken()` hívás először `turnstile.reset(widgetId)`, majd `turnstile.execute(widgetId)` — ez triggereli a challenge-t, és a `Promise` a CF-callback-re feloldódik (vagy 30s után reject-el).

## Frame-független

Nincs React / Vue / Svelte / Solid függőség — **vanilla DOM**. Bármilyen frontend-stack-be (vagy plain HTML-fájlba) bekötheted. A `container` egy sima `HTMLElement`.

## Licenc

[MIT](LICENSE)

---

**Karbantartó**: [PromNET](https://promnet.hu) — magyar Cloudflare-hosting + AI Site Builder + integrált NAV számlázás. *A PromNET regisztráció-form, hírlevél-strip és kapcsolatfelvevő mind ezt használja.*
