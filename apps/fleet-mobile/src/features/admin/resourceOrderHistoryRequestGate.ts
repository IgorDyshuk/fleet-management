export type ResourceOrderHistoryRequestKind = 'first_page' | 'load_more';

export interface ResourceOrderHistoryRequestToken {
  generation: number;
  kind: ResourceOrderHistoryRequestKind;
}

/**
 * Keeps request ownership independent from React renders. Starting a first-page
 * request invalidates every older response, including an in-flight load-more.
 */
export class ResourceOrderHistoryRequestGate {
  private activeFirstPageGeneration: number | null = null;

  private activeLoadMoreGeneration: number | null = null;

  private generation = 0;

  beginFirstPage(): ResourceOrderHistoryRequestToken {
    const token = {
      generation: ++this.generation,
      kind: 'first_page' as const,
    };
    this.activeFirstPageGeneration = token.generation;
    this.activeLoadMoreGeneration = null;
    return token;
  }

  beginLoadMore(): ResourceOrderHistoryRequestToken | null {
    if (
      this.activeFirstPageGeneration !== null
      || this.activeLoadMoreGeneration !== null
    ) {
      return null;
    }

    const token = {
      generation: ++this.generation,
      kind: 'load_more' as const,
    };
    this.activeLoadMoreGeneration = token.generation;
    return token;
  }

  finish(token: ResourceOrderHistoryRequestToken) {
    if (
      token.kind === 'first_page'
      && this.activeFirstPageGeneration === token.generation
    ) {
      this.activeFirstPageGeneration = null;
    }
    if (
      token.kind === 'load_more'
      && this.activeLoadMoreGeneration === token.generation
    ) {
      this.activeLoadMoreGeneration = null;
    }
    return this.isCurrent(token);
  }

  invalidate() {
    this.generation += 1;
    this.activeFirstPageGeneration = null;
    this.activeLoadMoreGeneration = null;
  }

  isCurrent(token: ResourceOrderHistoryRequestToken) {
    return token.generation === this.generation;
  }
}
