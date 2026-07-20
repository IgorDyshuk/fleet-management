import type { MockDemoAccount } from './mockAuthService.ts';

export type DemoAccountHint = Readonly<MockDemoAccount>;

export interface DemoLoginCatalog {
  listAccounts(): readonly DemoAccountHint[];
}

export class MockDemoLoginCatalog implements DemoLoginCatalog {
  private readonly accounts: readonly MockDemoAccount[];

  constructor(accounts: readonly MockDemoAccount[]) {
    this.accounts = accounts;
  }

  listAccounts(): readonly DemoAccountHint[] {
    return this.accounts.map((account) => ({ ...account }));
  }
}
