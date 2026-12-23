type Outcome = 'delivered' | 'answer-lost';

export class UnreliableNetwork {
  readonly down = new Set<string>();
  #loses: RegExp | null = null;

  loseNextAnswer(request: RegExp): void {
    this.#loses = request;
  }

  restoreAnswers(): void {
    this.#loses = null;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (this.down.has(url.origin)) throw new TypeError('servidor caído');
    const outcome: Outcome = this.#loses?.test(`${init?.method ?? 'GET'} ${url.pathname}`)
      ? 'answer-lost'
      : 'delivered';
    const response = await fetch(input, init);
    if (outcome === 'delivered') return response;
    this.#loses = null;
    await response.arrayBuffer();
    throw new TypeError('respuesta perdida');
  };
}
