# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: guest-isolation.spec.ts >> Guest Isolation & Route Authorization (Desktop & Mobile) >> 4. Guest on /clips (Desktop & Mobile) sees zero workspace Sidebar/MobileBottomNav, keeps Clips UI, Sign In opens Auth Modal, and Home goes to /
- Location: tests/e2e/guest-isolation.spec.ts:81:3

# Error details

```
Error: browserType.launch: Executable doesn't exist at /ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell
╔════════════════════════════════════════════════════════════╗
║ Looks like Playwright was just installed or updated.       ║
║ Please run the following command to download new browsers: ║
║                                                            ║
║     npx playwright install                                 ║
║                                                            ║
║ <3 Playwright Team                                         ║
╚════════════════════════════════════════════════════════════╝
```