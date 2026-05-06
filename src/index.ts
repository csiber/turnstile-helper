// Invisible Cloudflare Turnstile wrapper for HTML forms.
// Vanilla TS, no framework deps. Lazy script-load + Promise-wrapped execute().

const DEFAULT_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const DEFAULT_TIMEOUT_MS = 30_000;

export interface TurnstileHelperOpts {
  /** Cloudflare Turnstile site-key (public). */
  siteKey: string;
  /** DOM element to render the (invisible) widget into. Required. */
  container: HTMLElement;
  /** Optional: language hint. Default 'auto'. */
  language?: string;
  /** Optional: explicit script URL override (default Cloudflare CDN). */
  scriptUrl?: string;
  /** Optional: getToken() timeout in ms. Default 30 000. */
  timeoutMs?: number;
}

export interface TurnstileHelperInstance {
  /** Trigger the invisible challenge and resolve with a token. Throws on error/timeout. */
  getToken(): Promise<string>;
  /** Reset the widget — call after a failed submit so user can retry. */
  reset(): void;
  /** Tear down: remove the widget. The shared script stays loaded for the page. */
  destroy(): void;
}

// Local Turnstile API surface — kept module-private so consumers don't get a polluted global type.
interface TurnstileApi {
  render(
    container: HTMLElement | string,
    opts: {
      sitekey: string;
      size?: 'normal' | 'compact' | 'invisible' | 'flexible';
      language?: string;
      callback?: (token: string) => void;
      'error-callback'?: (err?: unknown) => void;
      'timeout-callback'?: () => void;
      'expired-callback'?: () => void;
    },
  ): string;
  execute(widgetId: string): void;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

const getTurnstile = (): TurnstileApi | undefined =>
  (globalThis as unknown as { turnstile?: TurnstileApi }).turnstile;

let scriptLoadPromise: Promise<void> | null = null;

function loadScript(url: string): Promise<void> {
  if (getTurnstile()) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>('script[data-turnstile-helper="1"]');
    if (!script) {
      script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.defer = true;
      script.dataset.turnstileHelper = '1';
      document.head.appendChild(script);
    }
    script.addEventListener('error', () =>
      reject(new Error('turnstile-helper: script failed to load')),
    );
    // Poll for window.turnstile — script.onload sometimes fires before the global is set.
    const start = Date.now();
    const tick = (): void => {
      if (getTurnstile()) return resolve();
      if (Date.now() - start > 10_000)
        return reject(new Error('turnstile-helper: script load timeout (10s)'));
      setTimeout(tick, 50);
    };
    tick();
  });
  return scriptLoadPromise;
}

/**
 * Sets up a Cloudflare Turnstile invisible widget. Loads the Turnstile script
 * lazily if not already present. Resolves once the widget is rendered and ready.
 */
export async function createTurnstile(
  opts: TurnstileHelperOpts,
): Promise<TurnstileHelperInstance> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  await loadScript(opts.scriptUrl ?? DEFAULT_SCRIPT_URL);
  const turnstile = getTurnstile();
  if (!turnstile) throw new Error('turnstile-helper: window.turnstile missing after load');

  let pendingResolve: ((token: string) => void) | null = null;
  let pendingReject: ((err: Error) => void) | null = null;
  let destroyed = false;

  const widgetId = turnstile.render(opts.container, {
    sitekey: opts.siteKey,
    size: 'invisible',
    language: opts.language ?? 'auto',
    callback: (token) => {
      pendingResolve?.(token);
      pendingResolve = pendingReject = null;
    },
    'error-callback': (err) => {
      pendingReject?.(new Error(`turnstile-helper: error-callback (${String(err ?? 'unknown')})`));
      pendingResolve = pendingReject = null;
    },
    'timeout-callback': () => {
      pendingReject?.(new Error('turnstile-helper: timeout-callback'));
      pendingResolve = pendingReject = null;
    },
    // expired-callback: silently invalidate — next getToken() call resets+executes again.
  });

  return {
    async getToken(): Promise<string> {
      if (destroyed) throw new Error('turnstile-helper: instance destroyed');
      const ts = getTurnstile();
      if (!ts) throw new Error('turnstile-helper: window.turnstile missing');

      pendingReject?.(new Error('turnstile-helper: superseded by new getToken() call'));
      pendingResolve = pendingReject = null;

      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingResolve = pendingReject = null;
          reject(new Error(`turnstile-helper: getToken() timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        pendingResolve = (t) => { clearTimeout(timer); resolve(t); };
        pendingReject = (e) => { clearTimeout(timer); reject(e); };
        try {
          ts.reset(widgetId);
          ts.execute(widgetId);
        } catch (e) {
          clearTimeout(timer);
          pendingResolve = pendingReject = null;
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      });
    },
    reset(): void {
      if (!destroyed) getTurnstile()?.reset(widgetId);
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      pendingReject?.(new Error('turnstile-helper: destroyed'));
      pendingResolve = pendingReject = null;
      try { getTurnstile()?.remove(widgetId); } catch { /* noop */ }
    },
  };
}
