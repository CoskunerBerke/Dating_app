import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    // Font dosyalarını data:font/woff2 base64 yerine gerçek /assets/*.woff2 dosyası olarak üret (sıfır CSP hatası)
    assetsInlineLimit: 0,
  },
})
