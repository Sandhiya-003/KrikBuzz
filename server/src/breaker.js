export function createBreaker({
  failureThreshold = 5,
  cooldownMs = 60_000,
  now = Date.now,
} = {}) {
  let consecutiveFailures = 0;
  let openUntil = 0;

  return {
    isOpen() {
      return consecutiveFailures >= failureThreshold && now() < openUntil;
    },
    onSuccess() {
      consecutiveFailures = 0;
      openUntil = 0;
    },
    onFailure() {
      consecutiveFailures += 1;
      if (consecutiveFailures >= failureThreshold) {
        openUntil = now() + cooldownMs;
      }
    },
    get failures() {
      return consecutiveFailures;
    },
  };
}
