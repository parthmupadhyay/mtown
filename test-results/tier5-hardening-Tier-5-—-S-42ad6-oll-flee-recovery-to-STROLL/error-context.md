# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tier5-hardening.spec.ts >> Tier 5 — Suite C: Crowds, Ragdoll Pool Saturation, 5-Star Police & Worst-Case Night Perf >> T5-08: Direct bullet ragdoll + re-hit, vehicle-pedestrian knockback, & full ragdoll/flee recovery to STROLL
- Location: tests/e2e/tier5-hardening.spec.ts:918:3

# Error details

```
"beforeAll" hook timeout of 60000ms exceeded.
```

```
TimeoutError: page.waitForFunction: Timeout 30000ms exceeded.
```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic:
    - button "[F3] Perf" [ref=e4] [cursor=pointer]
    - generic:
      - generic:
        - generic: DAY
        - generic: ☆☆☆☆☆
      - generic:
        - generic:
          - generic: HEALTH
          - generic: 100 / 100
    - generic: "[1] Unarmed"
```

# Test source

```ts
  81  |   const consoleErrors: string[] = [];
  82  |   const pageErrors: string[] = [];
  83  |   const failedResponses: string[] = [];
  84  |   const externalRequests: string[] = [];
  85  | 
  86  |   const onConsole = (msg: ConsoleMessage): void => {
  87  |     if (msg.type() === 'error') {
  88  |       consoleErrors.push(msg.text());
  89  |     }
  90  |   };
  91  | 
  92  |   const onPageError = (err: Error): void => {
  93  |     pageErrors.push(err.message);
  94  |   };
  95  | 
  96  |   const onResponse = (res: Response): void => {
  97  |     if (res.status() >= 400) {
  98  |       failedResponses.push(`${res.status()} ${res.url()}`);
  99  |     }
  100 |   };
  101 | 
  102 |   const onRequest = (req: Request): void => {
  103 |     const url = req.url();
  104 |     if (url.startsWith('data:') || url.startsWith('blob:')) {
  105 |       return;
  106 |     }
  107 |     try {
  108 |       const origin = new URL(url).origin;
  109 |       if (origin !== allowedOrigin) {
  110 |         externalRequests.push(url);
  111 |       }
  112 |     } catch {
  113 |       externalRequests.push(url);
  114 |     }
  115 |   };
  116 | 
  117 |   page.on('console', onConsole);
  118 |   page.on('pageerror', onPageError);
  119 |   page.on('response', onResponse);
  120 |   page.on('request', onRequest);
  121 | 
  122 |   const getViolations = (): PurityViolations => ({
  123 |     consoleErrors: [...consoleErrors],
  124 |     pageErrors: [...pageErrors],
  125 |     failedResponses: [...failedResponses],
  126 |     externalRequests: [...externalRequests],
  127 |   });
  128 | 
  129 |   const assertClean = (): void => {
  130 |     expect(consoleErrors, 'Expected zero console.error messages').toEqual([]);
  131 |     expect(pageErrors, 'Expected zero uncaught pageerror exceptions').toEqual([]);
  132 |     expect(failedResponses, 'Expected zero HTTP >= 400 responses').toEqual([]);
  133 |     expect(externalRequests, 'Expected zero external network requests').toEqual([]);
  134 |   };
  135 | 
  136 |   const reset = (): void => {
  137 |     consoleErrors.length = 0;
  138 |     pageErrors.length = 0;
  139 |     failedResponses.length = 0;
  140 |     externalRequests.length = 0;
  141 |   };
  142 | 
  143 |   const detach = (): void => {
  144 |     page.off('console', onConsole);
  145 |     page.off('pageerror', onPageError);
  146 |     page.off('response', onResponse);
  147 |     page.off('request', onRequest);
  148 |   };
  149 | 
  150 |   return {
  151 |     getViolations,
  152 |     assertClean,
  153 |     reset,
  154 |     detach,
  155 |   };
  156 | }
  157 | 
  158 | export async function focusGameCanvas(page: Page): Promise<void> {
  159 |   await page.evaluate(() => {
  160 |     const canvas = document.querySelector('#app canvas') as HTMLElement | null;
  161 |     if (canvas) {
  162 |       if (!canvas.hasAttribute('tabindex')) {
  163 |         canvas.setAttribute('tabindex', '0');
  164 |       }
  165 |       canvas.focus();
  166 |     }
  167 |     window.focus();
  168 |   });
  169 | }
  170 | 
  171 | export async function bootMTown(
  172 |   page: Page,
  173 |   options?: BootMTownOptions
  174 | ): Promise<MTownDebugState> {
  175 |   const targetPath = options?.path ?? '/';
  176 |   const minFrames = options?.minFrames ?? 5;
  177 |   const timeoutMs = options?.timeoutMs ?? 30_000;
  178 | 
  179 |   await page.goto(targetPath);
  180 | 
> 181 |   await page.waitForFunction(
      |              ^ TimeoutError: page.waitForFunction: Timeout 30000ms exceeded.
  182 |     (requiredFrames: number) => {
  183 |       const api = window.__MTOWN_DEBUG__;
  184 |       if (!api) {
  185 |         return false;
  186 |       }
  187 |       const state = api.getState();
  188 |       return state.ready === true && state.frameCount >= requiredFrames;
  189 |     },
  190 |     minFrames,
  191 |     { timeout: timeoutMs }
  192 |   );
  193 | 
  194 |   await focusGameCanvas(page);
  195 |   return getDebugState(page);
  196 | }
  197 | 
  198 | export async function getDebugState(page: Page): Promise<MTownDebugState> {
  199 |   return page.evaluate(() => {
  200 |     const api: MTownDebugAPI | undefined = window.__MTOWN_DEBUG__;
  201 |     if (!api) {
  202 |       throw new Error('window.__MTOWN_DEBUG__ is not mounted');
  203 |     }
  204 |     return api.getState();
  205 |   });
  206 | }
  207 | 
  208 | export async function waitFrames(
  209 |   page: Page,
  210 |   frames = 5,
  211 |   timeoutMs = 15_000
  212 | ): Promise<MTownDebugState> {
  213 |   const safeFrames = Math.max(1, Math.floor(frames));
  214 |   const initialState = await getDebugState(page);
  215 |   const targetFrame = initialState.frameCount + safeFrames;
  216 | 
  217 |   await page.waitForFunction(
  218 |     (goalFrame: number) => {
  219 |       const api = window.__MTOWN_DEBUG__;
  220 |       if (!api) {
  221 |         return false;
  222 |       }
  223 |       return api.getState().frameCount >= goalFrame;
  224 |     },
  225 |     targetFrame,
  226 |     { timeout: timeoutMs }
  227 |   );
  228 | 
  229 |   return getDebugState(page);
  230 | }
  231 | 
  232 | export async function holdKey(
  233 |   page: Page,
  234 |   code: string,
  235 |   durationMs: number
  236 | ): Promise<void> {
  237 |   await focusGameCanvas(page);
  238 |   await page.keyboard.down(code);
  239 |   try {
  240 |     if (durationMs > 0) {
  241 |       await page.waitForTimeout(durationMs);
  242 |     }
  243 |   } finally {
  244 |     await page.keyboard.up(code);
  245 |   }
  246 | }
  247 | 
  248 | export async function holdKeys(
  249 |   page: Page,
  250 |   codes: readonly string[],
  251 |   durationMs: number
  252 | ): Promise<void> {
  253 |   await focusGameCanvas(page);
  254 |   const pressed: string[] = [];
  255 |   try {
  256 |     for (const code of codes) {
  257 |       await page.keyboard.down(code);
  258 |       pressed.push(code);
  259 |     }
  260 |     if (durationMs > 0) {
  261 |       await page.waitForTimeout(durationMs);
  262 |     }
  263 |   } finally {
  264 |     for (let i = pressed.length - 1; i >= 0; i -= 1) {
  265 |       await page.keyboard.up(pressed[i]);
  266 |     }
  267 |   }
  268 | }
  269 | 
  270 | export async function pressKey(
  271 |   page: Page,
  272 |   code: string,
  273 |   holdMs = 80
  274 | ): Promise<void> {
  275 |   await holdKey(page, code, holdMs);
  276 | }
  277 | 
  278 | export async function holdMouseButton(
  279 |   page: Page,
  280 |   button: 'left' | 'right' | 'middle',
  281 |   durationMs: number
```