import {
  type MockAuthService,
  type MockDemoAccount,
} from './mockAuthService.ts';

export type DemoAccountHint = Readonly<MockDemoAccount>;

export interface DemoLoginCatalog {
  listAccounts(): readonly DemoAccountHint[];
  resetScenario(): Promise<void>;
}

export class MockDemoLoginCatalog implements DemoLoginCatalog {
  private readonly authService: MockAuthService;

  private readonly onReset?: () => Promise<void>;

  constructor(authService: MockAuthService, onReset?: () => Promise<void>) {
    this.authService = authService;
    this.onReset = onReset;
  }

  listAccounts(): readonly DemoAccountHint[] {
    return this.authService.listDemoAccounts();
  }

  async resetScenario(): Promise<void> {
    await this.authService.resetDemoScenario();
    await this.onReset?.();
  }
}
