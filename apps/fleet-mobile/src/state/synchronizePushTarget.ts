interface PresentationBoundary {
  reconcile(): Promise<boolean>;
  runSilently<Result>(operation: () => Promise<Result>): Promise<Result>;
}

/** Full notification catch-up must not block access to a single push target. */
export const synchronizePushTarget = <Result>(
  lifecycle: PresentationBoundary,
  synchronizeTarget: () => Promise<Result>,
): Promise<Result> => lifecycle.runSilently(() => {
  // reconcile keeps canPresent false until all canonical baselines are ready.
  // Navigation only needs the target's own authoritative access check.
  void lifecycle.reconcile().catch(() => false);
  return synchronizeTarget();
});
