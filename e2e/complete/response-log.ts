import type { BrowserContext } from '@playwright/test';

interface ReceivedBody {
  url: string;
  text: string;
}

const PRIVATE_FIELDS =
  /"(stage|etapa|phone|telefono|source|origin|contactId|contacts|followUps?|dueNote|revenue|income|ingresos|voidReason)"\s*:/i;

export class ResponseLog {
  readonly bodies: ReceivedBody[] = [];
  readonly #reading: Promise<void>[] = [];

  constructor(context: BrowserContext) {
    context.on('response', (response) => {
      const reading = response.body().then(
        (body) => {
          this.bodies.push({ url: response.url(), text: body.toString('utf8') });
        },
        (error: Error) => {
          this.bodies.push({ url: response.url(), text: `sin cuerpo: ${error.message}` });
        },
      );
      this.#reading.push(reading);
    });
  }

  async leaksOf(secrets: readonly string[]): Promise<string[]> {
    await Promise.all(this.#reading);
    return this.bodies.flatMap(({ url, text }) => {
      const found = secrets.filter((secret) => text.includes(secret));
      const field = url.includes('/api/') ? PRIVATE_FIELDS.exec(text)?.[0] : undefined;
      return [...found, ...(field ? [field] : [])].map((leak) => `${leak} en ${url}`);
    });
  }

  get apiBodies(): ReceivedBody[] {
    return this.bodies.filter(({ url }) => url.includes('/api/'));
  }
}
