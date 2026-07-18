import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [react(), cloudflare()],
  server: {
    // Bind IPv4 loopback so `localhost:5173` resolves regardless of whether
    // the OS maps `localhost` to 127.0.0.1 (IPv4) or ::1 (IPv6). Without
    // this Vite may bind IPv6-only and IPv4 browsers can't connect.
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
})