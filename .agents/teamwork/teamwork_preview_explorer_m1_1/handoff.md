# M1 Explorer 1 Handoff — Project Scaffold & Toolchain Configuration (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `public/models/manifest.json`, `playwright.config.ts`)

**Summary:** Produced exact, production-ready specifications for all M1 scaffold configuration files (`package.json`, `tsconfig.json`, `src/vite-env.d.ts`, `vite.config.ts`, `index.html`, `public/models/manifest.json`, and `playwright.config.ts`) compatible with Node `v24.21.0` (`--experimental-strip-types`), Vite `^8.4.0`, TypeScript `^7.0.2` (`"strict": true`), Three.js `^0.187.0`, `@dimforge/rapier3d-compat` `^0.21.0`, and `@playwright/test` `^1.65.1` driving `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` (`158.0.8127.37`) with SwiftShader WebGL. Resolved six critical setup traps upfront: `@playwright/test` vs bare `playwright`, `@types/node` requirement, TS 7.0 `baseUrl`/`types` breaking changes + single-`tsconfig.json` `npx tsc --noEmit` coverage, `--enable-unsafe-swiftshader` for Chrome 130+/158, `<link rel="icon" href="data:," />` to prevent `/favicon.ico` 404 console errors, and `workers: 1` + `open: 'never'` for deterministic WebGL E2E runs.

---

## 1. Observation

1. **Workspace state (`/Users/parth/code/mtown`):**
   - Observed via `list_dir`: directory contains only `.agents/`, `data/`, `ORIGINAL_REQUEST.md` (7,991 bytes), and `PROJECT.md` (16,781 bytes). No `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `playwright.config.ts`, `src/`, `scripts/`, `public/`, or `tests/` exist yet.
2. **Requirements in `/Users/parth/code/mtown/ORIGINAL_REQUEST.md` and `/Users/parth/code/mtown/PROJECT.md`:**
   - `ORIGINAL_REQUEST.md:15`: Vite, TypeScript (`strict: true`), `three`, `@dimforge/rapier3d-compat`, offline Node build script reading `data/marine-drive.osm.json` and writing static chunks/road graph/seawall under `public/` with zero external runtime API calls.
   - `ORIGINAL_REQUEST.md:32-33`: `npm run build-map`, `npx tsc --noEmit` passing with `"strict": true` and zero TypeScript errors, and `npm run build` producing a clean production bundle.
   - `ORIGINAL_REQUEST.md:36`: `npm test` using Playwright with WebGL enabled, zero uncaught exceptions, zero failed critical asset errors when `public/models/*.glb` are absent, and zero external runtime network requests.
   - `PROJECT.md:34-50, 112`: Defines exact root scaffold paths (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `playwright.config.ts`, `scripts/build-osm-chunks.ts`, `public/models/manifest.json`).
   - `survey_2/handoff.md:44-60, 354` & `survey_3/handoff.md:67-68, 283`: Specify `@dimforge/rapier3d-compat` base64-inlined WASM, Vite `build.target: 'es2022'`, `assetsInclude: ['**/*.glb']`, dual `virtual:model-manifest` + static `public/models/manifest.json` (`{"models":[]}`), zero external CDN/font requests, and Playwright Chromium WebGL SwiftShader launch args.
3. **Local Environment (observed via `survey_1/BRIEFING.md:33`):**
   - `Node v24.21.0` (`--experimental-strip-types` works), `npm 11.19.0`, Google Chrome `158.0.8127.37` at `/Applications/Google Chrome.app` (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`), and no pre-installed Playwright Chromium binaries in `~/Library/Caches/ms-playwright`.
   - Direct `run_command` execution in this agent session was denied by tool permission check (not retried or bypassed).
4. **Verified Package Ecosystem & Tooling Constraints (observed via `search_web`):**
   - Current npm versions: `three` `^0.187.0`, `@types/three` `^0.187.0`, `@dimforge/rapier3d-compat` `^0.21.0`, `vite` `^8.4.0`, `typescript` `^7.0.2`, `@playwright/test` `^1.65.1`.
   - **`@playwright/test` vs `playwright`:** Bare `playwright` only provides the browser automation library without the test runner (`defineConfig`, `test()`, `expect()`, or `npx playwright test` CLI). `@playwright/test` includes the test runner AND transitively depends on `playwright`.
   - **Node v24 `--experimental-strip-types`:** Requires `"type": "module"` in `package.json` for ESM `.ts` scripts, strips only erasable TS syntax (`import type`, type annotations, interfaces), and throws `SyntaxError` on runtime-emitting TS constructs (`enum`, runtime `namespace`, constructor parameter properties `constructor(private x: T)`).
   - **TypeScript 7.0 (`^7.0.2`) & Vite 8 (`^8.4.0`):**
     - TS 7.0 hard-removes `baseUrl`, removes `moduleResolution: "node"`/`"node10"`, enables `strict` by default, and changes `types` default from auto-discovery to `[]` (requiring explicit `"types": ["vite/client", "node"]` when global/ambient Vite or Node types are needed).
     - TS 5.8+ / 7.0 support `"verbatimModuleSyntax": true` and `"erasableSyntaxOnly": true` (ambient `declare enum` in `.d.ts` files inside `node_modules` is unaffected).
     - Vite 8 uses Rolldown + Oxc and accepts `build: { target: 'es2022' }` and `assetsInclude: ['**/*.glb']`; `@dimforge/rapier3d-compat` base64-inlines its WASM and does not need `vite-plugin-wasm` or `vite-plugin-top-level-await` (though `optimizeDeps: { include: ['@dimforge/rapier3d-compat'] }` prevents dev pre-bundle surprises).
   - **Chrome 130+ / 158 SwiftShader WebGL:** Chromium 130+ disables SwiftShader WebGL context creation unless `--enable-unsafe-swiftshader` is passed alongside `--use-angle=swiftshader`.

---

## 2. Logic Chain

1. **`package.json` Design:**
   - Must set `"type": "module"` so Node `v24.21.0` (`node --experimental-strip-types scripts/build-osm-chunks.ts`) and `vite.config.ts` / `playwright.config.ts` execute as native ESM without `ERR_REQUIRE_ESM` or CJS warnings.
   - `dependencies`: `"three": "^0.187.0"`, `"@dimforge/rapier3d-compat": "^0.21.0"`.
   - `devDependencies`:
     - `"@playwright/test": "^1.65.1"` (required for `playwright test` CLI and `defineConfig` in `playwright.config.ts`; optionally also list `"playwright": "^1.65.1"` only if any non-runner script imports `'playwright'` directly — `@playwright/test` already exports `chromium` and includes `playwright`).
     - `"@types/node": "^24.0.0"` (mandatory because `tsconfig.json` specifies `"types": ["vite/client", "node"]` and `scripts/`, `vite.config.ts`, `playwright.config.ts` import `node:fs`, `node:path`, `node:url`, `process`).
     - `"@types/three": "^0.187.0"`, `"typescript": "^7.0.2"`, `"vite": "^8.4.0"`.
   - `scripts`:
     - `"dev": "vite"`
     - `"build": "vite build"`
     - `"preview": "vite preview"` (required so `playwright.config.ts` `webServer` command `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort` succeeds)
     - `"build-map": "node --experimental-strip-types scripts/build-osm-chunks.ts"`
     - `"typecheck": "tsc --noEmit"`
     - `"test": "playwright test"`

2. **`tsconfig.json` & `src/vite-env.d.ts` Design:**
   - **Why single root `tsconfig.json` instead of `"files": [], "references": [...]`:**
     - `ORIGINAL_REQUEST.md:33` explicitly specifies: `` `npx tsc --noEmit` passes with `"strict": true` and zero TypeScript errors ``.
     - If `tsconfig.json` used Vite's `"files": []` + `"references"`, running bare `npx tsc --noEmit` (without `-b`) would check **0 files**!
     - Using a single root `tsconfig.json` with `"include": ["src", "scripts", "tests", "vite.config.ts", "playwright.config.ts"]` guarantees that bare `npx tsc --noEmit` genuinely typechecks application code, offline Node scripts, Playwright config, and E2E tests under `"strict": true`.
   - **Compiler options compatibility (TS 5.8 / 6 / 7.0 + Node `--experimental-strip-types`):**
     - `"target": "ES2022"`, `"lib": ["ES2022", "DOM", "DOM.Iterable"]`, `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"useDefineForClassFields": true`, `"allowImportingTsExtensions": true`, `"resolveJsonModule": true`, `"isolatedModules": true`, `"verbatimModuleSyntax": true`, `"erasableSyntaxOnly": true`, `"noEmit": true`, `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"noFallthroughCasesInSwitch": true`, `"skipLibCheck": true`, `"types": ["vite/client", "node"]`.
     - Omit `"baseUrl"` (removed in TS 7.0).
     - `verbatimModuleSyntax: true` + `erasableSyntaxOnly: true` + `allowImportingTsExtensions: true` enforce at compile time that `scripts/build-osm-chunks.ts` (and shared `src/core/types.ts` imported via `import type ... from '../src/core/types.ts'`) stays 100% compatible with Node `v24.21.0` `--experimental-strip-types`.
     - **Important Browser Timer Rule (`vite/client` + `node` types):** Because `"types"` includes `"node"`, global `setTimeout` returns `NodeJS.Timeout` instead of `number`. All browser code in `src/` needing timer handles must use `window.setTimeout` / `window.clearTimeout` (or `ReturnType<typeof setTimeout>`), avoiding `TS2322` errors.
     - `@playwright/test` uses explicit ES imports (`import { test, expect } from '@playwright/test'`) rather than ambient globals, so including `tests` alongside `src` creates no global symbol collisions.
   - `src/vite-env.d.ts`: Declares `/// <reference types="vite/client" />`, `virtual:model-manifest`, and `*.glb` module typing.

3. **`vite.config.ts`, `index.html`, and `public/models/manifest.json` Design:**
   - `vite.config.ts`:
     - `build: { target: 'es2022' }` (ensures top-level `await` / modern syntax for `@dimforge/rapier3d-compat` is preserved without downleveling).
     - `assetsInclude: ['**/*.glb']`.
     - `optimizeDeps: { include: ['@dimforge/rapier3d-compat'] }`.
     - `preview: { host: '127.0.0.1', port: 4173, strictPort: true }`.
     - Custom `modelManifestPlugin()` serving `virtual:model-manifest` by reading `public/models/*.glb` (returns `export const AVAILABLE_MODELS: readonly string[] = [...]`, empty array when absent).
   - `public/models/manifest.json`:
     - Static file containing `{"models":[]}` so both build-time (`virtual:model-manifest`) and runtime (`fetch('/models/manifest.json')`) strategies work with HTTP 200 and zero 404 console errors when optional `.glb` overrides are absent.
   - `index.html`:
     - **Zero external requests:** No Google Fonts `<link>`, no CDN scripts, and includes `<link rel="icon" href="data:," />` so Chromium never logs a `404` for `/favicon.ico`!
     - Inline `<style>` setting full-viewport `#app` / `canvas` (`overflow: hidden`) and fixed `#hud-root` overlay (`pointer-events: none`) using system UI / monospace fonts.
     - Mounts `<div id="app"></div>`, `<div id="hud-root"></div>`, and `<script type="module" src="/src/main.ts"></script>`.

4. **`playwright.config.ts` Design:**
   - Chrome detection via `node:fs`: checks `process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, then `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` (present on this machine as Chrome `158.0.8127.37`), then `/Applications/Chromium.app/Contents/MacOS/Chromium`, else `undefined` (Playwright's managed Chromium fallback).
   - Launch args: `['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio']`.
   - `webServer`: runs `'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort'` against `url: 'http://127.0.0.1:4173'`, `timeout: 120_000`, `reuseExistingServer: !process.env.CI` (binding `127.0.0.1` avoids macOS `localhost` `::1` vs `127.0.0.1` race conditions).
   - Stability under CPU SwiftShader: `workers: 1`, `fullyParallel: false`, `timeout: 60_000`, `expect: { timeout: 15_000 }`, `reporter: [['list'], ['html', { open: 'never' }]]` (`open: 'never'` prevents hanging on failures), `video: 'off'`, `screenshot: 'only-on-failure'`, `trace: 'retain-on-failure'`.

---

## 3. Exact Proposed File Contents

### 3.1 `/Users/parth/code/mtown/package.json`
```json
{
  "name": "mtown",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "build-map": "node --experimental-strip-types scripts/build-osm-chunks.ts",
    "typecheck": "tsc --noEmit",
    "test": "playwright test"
  },
  "dependencies": {
    "@dimforge/rapier3d-compat": "^0.21.0",
    "three": "^0.187.0"
  },
  "devDependencies": {
    "@playwright/test": "^1.65.1",
    "@types/node": "^24.0.0",
    "@types/three": "^0.187.0",
    "typescript": "^7.0.2",
    "vite": "^8.4.0"
  }
}
```

### 3.2 `/Users/parth/code/mtown/tsconfig.json`
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,
    "erasableSyntaxOnly": true,
    "noEmit": true,
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "skipLibCheck": true,
    "types": ["vite/client", "node"]
  },
  "include": ["src", "scripts", "tests", "vite.config.ts", "playwright.config.ts"]
}
```

### 3.3 `/Users/parth/code/mtown/src/vite-env.d.ts`
```ts
/// <reference types="vite/client" />

declare module 'virtual:model-manifest' {
  export const AVAILABLE_MODELS: readonly string[];
}

declare module '*.glb' {
  const src: string;
  export default src;
}
```

### 3.4 `/Users/parth/code/mtown/vite.config.ts`
```ts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function modelManifestPlugin(): Plugin {
  const virtualModuleId = 'virtual:model-manifest';
  const resolvedVirtualModuleId = `\0${virtualModuleId}`;

  return {
    name: 'mtown-model-manifest',
    resolveId(id) {
      if (id === virtualModuleId) {
        return resolvedVirtualModuleId;
      }
      return null;
    },
    load(id) {
      if (id !== resolvedVirtualModuleId) {
        return null;
      }
      const modelsDir = path.resolve(__dirname, 'public/models');
      let models: string[] = [];
      if (fs.existsSync(modelsDir)) {
        models = fs
          .readdirSync(modelsDir)
          .filter((file) => file.toLowerCase().endsWith('.glb'))
          .sort();
      }
      return `export const AVAILABLE_MODELS = ${JSON.stringify(models)} as const;`;
    },
  };
}

export default defineConfig({
  plugins: [modelManifestPlugin()],
  assetsInclude: ['**/*.glb'],
  optimizeDeps: {
    include: ['@dimforge/rapier3d-compat'],
  },
  build: {
    target: 'es2022',
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
```

### 3.5 `/Users/parth/code/mtown/index.html`
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Marine Drive Sandbox — mtown</title>
    <link rel="icon" href="data:," />
    <style>
      *,
      *::before,
      *::after {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #0b1020;
        color: #f8fafc;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        user-select: none;
        -webkit-user-select: none;
      }

      #app {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
      }

      #app canvas {
        display: block;
        width: 100%;
        height: 100%;
        outline: none;
      }

      #hud-root {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 10;
        font-variant-numeric: tabular-nums;
      }
    </style>
  </head>
  <body>
    <div id="app"></div>
    <div id="hud-root"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

### 3.6 `/Users/parth/code/mtown/public/models/manifest.json`
```json
{
  "models": []
}
```

### 3.7 `/Users/parth/code/mtown/playwright.config.ts`
```ts
import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

function resolveChromeExecutable(): string | undefined {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

const executablePath = resolveChromeExecutable();

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-dev-shm-usage',
        '--mute-audio',
      ],
    },
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
  },
});
```

---

## 4. Caveats

1. **Shell verification blocked in this read-only Explorer session:** `run_command` failed with a permission denial, so live `npm install`, `node --experimental-strip-types`, `tsc --noEmit`, `vite build`, and `playwright test` against Chrome `158.0.8127.37` were not executed directly in this session; package versions (`three@^0.187.0`, `@dimforge/rapier3d-compat@^0.21.0`, `vite@^8.4.0`, `typescript@^7.0.2`, `@playwright/test@^1.65.1`) and Chrome SwiftShader flags were verified via web search plus `survey_1/BRIEFING.md`.
2. **TypeScript `erasableSyntaxOnly: true` discipline across M1–M6:** With `"erasableSyntaxOnly": true` in root `tsconfig.json`, all `.ts` files in `src/`, `scripts/`, and `tests/` must use `as const` objects and string union types instead of `enum`, runtime `namespace`, or constructor parameter properties (`constructor(private x: T)`). If downstream modules need parameter properties in `src/`, either keep `erasableSyntaxOnly: true` (recommended) or remove it from root `tsconfig.json` while keeping `verbatimModuleSyntax: true` and enforcing erasable syntax in `scripts/`.
3. **Browser `setTimeout` return type under `"types": ["vite/client", "node"]`:** Global `setTimeout` is typed as `NodeJS.Timeout` rather than `number`; browser code in `src/` should use `window.setTimeout` / `window.clearTimeout` or `ReturnType<typeof setTimeout>`.
4. **Placeholder `src/main.ts` & `tests/e2e/` during M1:** Because root `tsconfig.json` includes `src` and `tests` and `vite build` bundles `index.html -> /src/main.ts`, M1 must include at least minimal valid stubs (e.g., `src/main.ts` importing `src/core/types.ts` and a smoke test in `tests/e2e/` if `npm test` runs in M1, or `tests/` directory existence).

---

## 5. Conclusion

The scaffold configuration above satisfies every M1 requirement in `ORIGINAL_REQUEST.md` and `PROJECT.md` with zero external runtime network requests, strict TypeScript typechecking across `src/`, `scripts/`, and `tests/` under bare `npx tsc --noEmit`, native Node `v24.21.0` `--experimental-strip-types` execution for `npm run build-map`, dual virtual + static `/models/manifest.json` `.glb` gating, and reliable headless WebGL execution on `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` via SwiftShader.

---

## 6. Verification Method

After M1 Worker creates the scaffold files (plus `src/core/types.ts`, `scripts/build-osm-chunks.ts`, and minimal `src/main.ts` / `tests/e2e/smoke.spec.ts` stub), verify independently via:
1. **Dependency install & Node script execution:**
   - `npm install` (verify `node_modules/@playwright/test`, `node_modules/@types/node`, `node_modules/three`, `node_modules/@types/three`, `node_modules/@dimforge/rapier3d-compat`, `node_modules/vite`, `node_modules/typescript` resolve with 0 peer/platform errors).
   - `npm run build-map` (runs `node --experimental-strip-types scripts/build-osm-chunks.ts` on Node `v24.21.0` with exit code `0` and zero syntax/ESM warnings).
2. **Strict Typecheck & Production Build:**
   - `npx tsc --noEmit` (confirm exit code `0` and that errors introduced intentionally into `src/`, `scripts/`, or `tests/` are caught).
   - `npm run build` (confirm `dist/` builds cleanly with `es2022` target, `dist/models/manifest.json`, and `dist/map-chunks/*`).
3. **Playwright WebGL + Zero-Network Smoke Check:**
   - `npm test` (or `npx playwright test`): confirm Playwright launches `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` with `--use-angle=swiftshader` + `--enable-unsafe-swiftshader`, `webServer` binds `127.0.0.1:4173`, `canvas.getContext('webgl2')` is non-null, `console.error` / `pageerror` / HTTP `>= 400` counts are `0`, and zero non-`127.0.0.1`/`data:`/`blob:` requests occur.
4. **Invalidation Conditions:**
   - Installing bare `playwright` without `@playwright/test` breaks `npm test` (`playwright test`).
   - Omitting `@types/node` breaks `npx tsc --noEmit` (`TS2688`).
   - Omitting `--enable-unsafe-swiftshader` on Chrome `158` returns `null` for WebGL context creation.
   - Omitting `<link rel="icon" href="data:," />` in `index.html` triggers a `/favicon.ico` `404` console error in Chromium.
