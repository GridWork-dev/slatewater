import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Anyone who hosts the build also has to pass on the licence texts. */
function licences(): Plugin {
  return {
    name: 'licences',
    apply: 'build',
    generateBundle() {
      for (const fileName of ['LICENSE', 'THIRD-PARTY-NOTICES.md'])
        this.emitFile({ type: 'asset', fileName, source: readFileSync(fileName, 'utf8') })
    },
  }
}

/** The built page may load its own files and nothing else. */
function ownFilesOnly(): Plugin {
  return {
    name: 'own-files-only',
    apply: 'build',
    transformIndexHtml: () => [{
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'",
      },
    }],
  }
}

// Relative addresses, so the build also works in a subfolder.
export default defineConfig({ base: './', plugins: [react(), licences(), ownFilesOnly()] })
