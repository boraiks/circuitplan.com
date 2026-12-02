import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The app imports the core, the catalog and the fixtures from the repository root.
    fs: { allow: ['..'] },
  },
});
