import { useEffect, useRef } from 'react';

type Close = () => void;

// Open dialogs, topmost last. Escape and the browser's Back button close the top one.
const stack: Array<{ close: Close }> = [];
let historyDepth = 0;
let ignorePop = false;
let scheduled = false;

/** Keep one history entry per open dialog. Deferred so StrictMode's remount is a no-op. */
function syncHistory() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    if (ignorePop) return; // runs again when the pending popstate arrives
    while (historyDepth < stack.length) {
      window.history.pushState({ dialog: ++historyDepth }, '');
    }
    if (historyDepth > stack.length) {
      const steps = historyDepth - stack.length;
      historyDepth = stack.length;
      ignorePop = true;
      window.history.go(-steps);
    }
  }, 0);
}

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') stack[stack.length - 1]?.close();
  });
  window.addEventListener('popstate', () => {
    if (ignorePop) {
      ignorePop = false;
    } else if (historyDepth > 0) {
      historyDepth--;
      stack[stack.length - 1]?.close();
    }
    // If the dialog refused to close (unsaved changes), this restores its entry.
    syncHistory();
  });
}

export function useDismiss(onClose: Close) {
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    const entry = { close: () => latest.current() };
    stack.push(entry);
    syncHistory();
    return () => {
      stack.splice(stack.indexOf(entry), 1);
      syncHistory();
    };
  }, []);
}
