import { defineConfig } from '@playwright/test';
import path from 'node:path';
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120000,
  workers: 1,
  webServer: {
    command: `"${path.resolve('.venv/Scripts/python.exe')}" scripts/e2e_server.py`,
    url: 'http://127.0.0.1:8798/api/meta',
    reuseExistingServer: false,
    timeout: 30000,
  },
  use: { baseURL: 'http://127.0.0.1:8798', channel: 'msedge', viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  reporter: [['list']],
});
