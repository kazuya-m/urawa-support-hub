import { type Browser, chromium, errors, type Page } from 'playwright';
import { ErrorCodes } from '@/shared/errors/ErrorCodes.ts';
import { CloudLogger } from '@/shared/logging/CloudLogger.ts';
import { LogCategory } from '@/shared/logging/types.ts';
import { toErrorInfo } from '@/shared/utils/errorUtils.ts';

export interface PageTimeouts {
  navigation: number;
  element: number;
}

export async function withBrowserPage<T>(
  timeouts: PageTimeouts,
  use: (page: Page) => Promise<T>,
): Promise<T> {
  const browser = await chromium.launch({ timeout: timeouts.navigation });
  try {
    const page = await browser.newPage({
      extraHTTPHeaders: { 'Accept-Language': 'ja-JP,ja;q=0.9,en;q=0.8' },
      viewport: { width: 1280, height: 720 },
    });
    page.setDefaultTimeout(timeouts.element);
    page.setDefaultNavigationTimeout(timeouts.navigation);
    return await use(page);
  } finally {
    await closeBrowser(browser);
  }
}

export async function openPage(page: Page, url: string, contentSelector: string): Promise<void> {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  try {
    await page.waitForSelector(contentSelector, { state: 'attached' });
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
  }
}

async function closeBrowser(browser: Browser): Promise<void> {
  try {
    await browser.close();
  } catch (error) {
    CloudLogger.warning('Failed to close browser', {
      category: LogCategory.SYSTEM,
      context: { stage: 'browser_cleanup' },
      error: toErrorInfo(error, ErrorCodes.BROWSER_CLOSE_ERROR, true),
    });
  }
}
