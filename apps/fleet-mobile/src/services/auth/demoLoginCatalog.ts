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

  constructor(authService: MockAuthService) {
    this.authService = authService;
  }

  listAccounts(): readonly DemoAccountHint[] {
    return this.authService.listDemoAccounts();
  }

  resetScenario(): Promise<void> {
    return this.authService.resetDemoScenario();
  }
}
