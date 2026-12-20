import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

/** Loads a REST resource; returns { data, error, loading, reload }. */
export function useApi(url, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(async () => {
    if (!url) return;
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await api.get(url), error: null, loading: false });
    } catch (e) {
      setState({ data: null, error: e, loading: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...deps]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

/** Wraps an action (POST etc.) with busy/error/result state for forms and buttons. */
export function useAction(fn) {
  const [state, setState] = useState({ busy: false, error: null, result: null });
  const run = async (...args) => {
    setState({ busy: true, error: null, result: null });
    try {
      const result = await fn(...args);
      setState({ busy: false, error: null, result });
      return result;
    } catch (e) {
      setState({ busy: false, error: e, result: null });
      return undefined;
    }
  };
  return { ...state, run, reset: () => setState({ busy: false, error: null, result: null }) };
}
