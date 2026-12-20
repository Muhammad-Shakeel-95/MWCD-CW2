import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the React dev server forwards /api calls to the Express REST API on port 4000.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
});
