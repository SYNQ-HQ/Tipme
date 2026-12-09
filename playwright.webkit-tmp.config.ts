// TEMPORARY (fix/safari-bugs): the repo's config with every project swapped for a WebKit twin of the
// same name, as PR #411's E2E_BROWSER=webkit does: desktop is Desktop Safari, mobile an iPhone 15.
// Only .github/workflows/tmp-safari-webkit.yml uses it. Removed before the pull request.
import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

export default defineConfig({
  ...base,
  projects: (base.projects ?? []).map((project) => ({
    ...project,
    timeout: 60_000,
    use: {
      ...project.use,
      ...(project.name === 'mobile'
        ? devices['iPhone 15']
        : devices['Desktop Safari']),
    },
  })),
});
