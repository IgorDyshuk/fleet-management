export function clampAdminPagerIndex(index: number, tabCount: number): number {
  'worklet';

  return Math.max(0, Math.min(Math.round(index), tabCount - 1));
}

export function getAdminPagerOffset(
  index: number,
  viewportWidth: number,
  tabCount: number,
): number {
  'worklet';

  return clampAdminPagerIndex(index, tabCount) * Math.max(viewportWidth, 0);
}

export function getAdminPagerIndexFromOffset(
  offset: number,
  viewportWidth: number,
  tabCount: number,
): number {
  'worklet';

  if (viewportWidth <= 0) {
    return 0;
  }

  return clampAdminPagerIndex(offset / viewportWidth, tabCount);
}

export function getAdminPagerProgress(
  offset: number,
  viewportWidth: number,
  tabCount: number,
): number {
  'worklet';

  if (viewportWidth <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(offset / viewportWidth, tabCount - 1));
}
