export function createCaptureWatchdog({
  attemptId,
  delayedMs,
  timeoutMs,
  onDelayed,
  onTimeout,
}) {
  let active = true;
  const delayedTimer = setTimeout(() => {
    if (active) onDelayed?.(attemptId);
  }, delayedMs);
  const timeoutTimer = setTimeout(() => {
    if (active) onTimeout?.(attemptId);
  }, timeoutMs);

  const stop = () => {
    if (!active) return;
    active = false;
    clearTimeout(delayedTimer);
    clearTimeout(timeoutTimer);
  };

  return { stop, cancel: stop };
}
