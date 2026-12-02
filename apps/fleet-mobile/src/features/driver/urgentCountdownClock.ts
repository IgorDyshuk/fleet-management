/** Recompute from the deadline after every wake-up; never accumulate timer drift. */
export const getUrgentCountdownFrame = (deadlineAt: number, now: number) => {
  const remaining = Math.max(0, deadlineAt - now);
  const secondsLeft = Math.ceil(remaining / 1_000);
  return {
    secondsLeft,
    nextTickInMs: secondsLeft > 0 ? remaining - (secondsLeft - 1) * 1_000 : null,
  };
};
