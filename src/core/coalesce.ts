/**
 * Wraps `fn` so that calls in the same turn of the event loop run it once,
 * in a microtask. Unlike a debounce it uses no timer, so it is not held back
 * while Obsidian's window is in the background.
 */
export function coalesce(fn: () => void): () => void {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      fn();
    });
  };
}
