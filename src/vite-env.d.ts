/// <reference types="vite/client" />

declare module 'virtual:model-manifest' {
  export const AVAILABLE_MODELS: readonly string[];
}

declare module '*.glb' {
  const src: string;
  export default src;
}
