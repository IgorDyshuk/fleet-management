/** Align a chip without requesting an offset past either edge of its strip. */
export function getFilterScrollOffset(
  chipX: number,
  viewportWidth: number,
  contentWidth: number,
  currentOffset: number,
): number | null {
  if (viewportWidth <= 0 || contentWidth <= 0) return null;
  const maxOffset = Math.max(0, contentWidth - viewportWidth);
  const offset = Math.min(maxOffset, Math.max(0, chipX - 12));
  return Math.abs(offset - currentOffset) < 1 ? null : offset;
}
