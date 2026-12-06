let timerId: ReturnType<typeof setInterval> | null = null;

self.onmessage = (event: MessageEvent<{ type: 'start' | 'stop'; intervalMs?: number }>) => {
  const { type, intervalMs = 25 } = event.data;

  if (type === 'start') {
    if (timerId !== null) {
      clearInterval(timerId);
    }
    self.postMessage({ type: 'tick' });
    timerId = setInterval(() => {
      self.postMessage({ type: 'tick' });
    }, intervalMs);
  } else if (type === 'stop') {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }
};
