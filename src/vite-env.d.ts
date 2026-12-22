/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_OAUTH_GOOGLE_ENABLED?: string;
  readonly VITE_OAUTH_AZURE_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
