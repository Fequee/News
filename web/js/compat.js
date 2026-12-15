// If the browser blocks localStorage (private mode, embedded previews), fall back
// to an in-memory store so the site still works for this visit.
(function () {
  try {
    localStorage.setItem("__t", "1");
    localStorage.removeItem("__t");
  } catch (_) {
    const mem = {};
    const store = {
      getItem: (k) => (k in mem ? mem[k] : null),
      setItem: (k, v) => { mem[k] = String(v); },
      removeItem: (k) => { delete mem[k]; },
    };
    try { Object.defineProperty(window, "localStorage", { value: store, configurable: true }); } catch (_) {}
  }
  // history.pushState can be refused inside sandboxed frames
  const push = history.pushState.bind(history);
  history.pushState = function () { try { push.apply(null, arguments); } catch (_) {} };
})();
