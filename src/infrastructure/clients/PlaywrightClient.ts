import { Browser, chromium, type ElementHandle, Page } from 'playwright';

/**
 * Playwrightページの抽象化インターフェース
 * Playwrightの型を直接利用して、不要な型の増殖を防ぐ
 * #212 で Playwright の Page を直接使う形にして廃止する
 */
export interface IPage {
  $eval<R>(selector: string, pageFunction: (element: Element) => R): Promise<R>;
  $(selector: string): Promise<ElementHandle | null>;
  $$(selector: string): Promise<ElementHandle[]>;
  setExtraHTTPHeaders(headers: Record<string, string>): Promise<void>;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  waitForSelector(selector: string, options?: { timeout?: number }): Promise<ElementHandle | null>;
}

/**
 * Playwrightページのラッパー実装
 */
class PlaywrightPage implements IPage {
  constructor(private page: Page) {}

  async $eval<R>(selector: string, pageFunction: (element: Element) => R): Promise<R> {
    return await this.page.$eval(selector, pageFunction);
  }

  async $(selector: string) {
    return await this.page.$(selector);
  }

  async $$(selector: string) {
    return await this.page.$$(selector);
  }

  async setExtraHTTPHeaders(headers: Record<string, string>): Promise<void> {
    await this.page.setExtraHTTPHeaders(headers);
  }

  async setViewportSize(size: { width: number; height: number }): Promise<void> {
    await this.page.setViewportSize(size);
  }

  async waitForTimeout(ms: number): Promise<void> {
    await this.page.waitForTimeout(ms);
  }

  async waitForSelector(selector: string, options?: { timeout?: number }) {
    return await this.page.waitForSelector(selector, options);
  }
}

/**
 * Playwright具象実装クライアント
 */
export class PlaywrightClient {
  private browser: Browser | null = null;
  private navigationTimeout = 30000;

  async launch(timeout = 30000): Promise<void> {
    this.browser = await chromium.launch({
      headless: true, // 一旦headlessに戻す
      timeout,
    });
    this.navigationTimeout = timeout;
  }

  async createPage(timeout = 30000): Promise<IPage> {
    if (!this.browser) {
      throw new Error('Browser not launched. Call launch() first.');
    }

    const context = await this.browser.newContext();
    const page = await context.newPage();

    // タイムアウト設定
    page.setDefaultTimeout(timeout);
    page.setDefaultNavigationTimeout(this.navigationTimeout);

    return new PlaywrightPage(page);
  }

  async navigateToPage(page: IPage, url: string): Promise<void> {
    const playwrightPage = (page as PlaywrightPage)['page'];
    await playwrightPage.goto(url, { waitUntil: 'domcontentloaded' });
    // 追加で短い待機を入れる
    await playwrightPage.waitForTimeout(1000);
  }

  async waitForContent(page: IPage, selector: string, timeout = 5000): Promise<void> {
    await page.waitForSelector(selector, { timeout });
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }
}
