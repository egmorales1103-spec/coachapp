import type { BrowserContext, Page, Response } from '@playwright/test';

interface ReceivedBody {
  url: string;
  text: string;
}

const PRIVATE_FIELDS =
  /"(stage|etapa|phone|telefono|source|origin|contactId|contacts|followUps?|dueNote|revenue|income|ingresos|voidReason)"\s*:/i;
const STATUSES_WITHOUT_BODY = [204, 304];
const IMMUTABLE_ASSET = /^\/assets\/[^/]+-[\w-]{8}\.\w+$/;

export class ResponseLog {
  readonly #bodies: ReceivedBody[] = [];
  readonly #unreadable: string[] = [];
  readonly #droppedAssets = new Set<string>();
  readonly #reading: Promise<void>[] = [];

  constructor(private readonly context: BrowserContext) {
    context.on('response', (response) => {
      if (STATUSES_WITHOUT_BODY.includes(response.status())) return;
      this.#reading.push(this.#read(response));
    });
  }

  async #read(response: Response): Promise<void> {
    const url = response.url();
    try {
      this.#bodies.push({ url, text: (await response.body()).toString('utf8') });
    } catch (error) {
      if (response.ok() && IMMUTABLE_ASSET.test(new URL(url).pathname)) {
        this.#droppedAssets.add(url);
        return;
      }
      const reason = error instanceof Error ? error.message : String(error);
      this.#unreadable.push(`${response.status()} ${url} no se pudo leer: ${reason}`);
    }
  }

  async settle(): Promise<void> {
    await Promise.all(this.#reading);
  }

  async settleBeforeLeaving(page: Page): Promise<void> {
    await page.waitForLoadState('networkidle');
    await this.settle();
  }

  async #readDroppedAssets(): Promise<void> {
    for (const url of this.#droppedAssets) {
      const response = await this.context.request.get(url);
      if (response.ok()) this.#bodies.push({ url, text: (await response.body()).toString('utf8') });
      else this.#unreadable.push(`${response.status()} ${url} no se pudo volver a leer`);
    }
    this.#droppedAssets.clear();
  }

  async problemsWith(secrets: readonly string[]): Promise<string[]> {
    await this.settle();
    await this.#readDroppedAssets();
    const leaks = this.#bodies.flatMap(({ url, text }) => {
      const found = secrets.filter((secret) => text.includes(secret));
      const field = url.includes('/api/') ? PRIVATE_FIELDS.exec(text)?.[0] : undefined;
      return [...found, ...(field ? [field] : [])].map((leak) => `${leak} en ${url}`);
    });
    return [...this.#unreadable, ...leaks];
  }

  get apiBodies(): ReceivedBody[] {
    return this.#bodies.filter(({ url }) => url.includes('/api/'));
  }
}
