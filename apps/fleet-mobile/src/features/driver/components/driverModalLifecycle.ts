export type ModalCloseCompletion = 'complete' | 'ignore' | 'resume';
export type ModalVisibilityTransition = 'close' | 'none' | 'resume';

interface ResolveModalCloseCompletionOptions {
  activeCloseToken: number;
  closeToken: number;
  currentVisibilityRevision: number;
  notifyParent: boolean;
  visible: boolean;
  visibilityRevisionAtStart: number;
}

export function resolveModalCloseCompletion({
  activeCloseToken,
  closeToken,
  currentVisibilityRevision,
  notifyParent,
  visible,
  visibilityRevisionAtStart,
}: ResolveModalCloseCompletionOptions): ModalCloseCompletion {
  if (closeToken !== activeCloseToken) {
    return 'ignore';
  }

  const visibilityChangedDuringClose =
    currentVisibilityRevision !== visibilityRevisionAtStart;

  if (visible && (!notifyParent || visibilityChangedDuringClose)) {
    return 'resume';
  }

  return 'complete';
}

export function canStartModalSwipe(
  canDismiss: boolean,
  isClosing: boolean,
) {
  return canDismiss && !isClosing;
}

interface ResolveModalVisibilityTransitionOptions {
  isClosing: boolean;
  previousVisible: boolean;
  retainPresentation: boolean;
  visible: boolean;
}

export function resolveModalVisibilityTransition({
  isClosing,
  previousVisible,
  retainPresentation,
  visible,
}: ResolveModalVisibilityTransitionOptions): ModalVisibilityTransition {
  if (visible === previousVisible) {
    return 'none';
  }

  if (visible) {
    return isClosing ? 'resume' : 'none';
  }

  return retainPresentation && !isClosing ? 'close' : 'none';
}

interface ShouldDismissModalSwipeOptions {
  canDismiss: boolean;
  distance: number;
  minimumDistance: number;
  minimumVelocity: number;
  velocity: number;
}

export function shouldDismissModalSwipe({
  canDismiss,
  distance,
  minimumDistance,
  minimumVelocity,
  velocity,
}: ShouldDismissModalSwipeOptions) {
  return (
    canDismiss &&
    (distance >= minimumDistance || velocity >= minimumVelocity)
  );
}
