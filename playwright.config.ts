import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:1431';

export default defineConfig({
  testDir: './tests',
  outputDir: './target/ui-tests',
  use: { baseURL, channel: 'msedge', viewport: { width: 840, height: 640 } },
  webServer: { command: 'npm run preview:browser', url: baseURL + '/browser-preview/', reuseExistingServer: true },
});
