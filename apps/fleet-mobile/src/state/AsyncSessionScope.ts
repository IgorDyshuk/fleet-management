export class AsyncSessionScope {
  private active = false;

  private epoch = 0;

  get isActive() {
    return this.active;
  }

  activate() {
    this.active = true;
  }

  deactivate() {
    this.active = false;
    this.epoch += 1;
  }

  async run<Result>(operation: () => Promise<Result>): Promise<Result> {
    const operationEpoch = this.epoch;
    this.assertActive(operationEpoch);
    const result = await operation();
    this.assertActive(operationEpoch);
    return result;
  }

  private assertActive(expectedEpoch: number) {
    if (!this.active || expectedEpoch !== this.epoch) {
      throw new Error('Session is no longer active.');
    }
  }
}
