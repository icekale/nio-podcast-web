import { useCallback, useEffect, useRef, useState } from 'react';

export function useStored(key, decode) {
  const read = useCallback(() => {
    try { return decode(JSON.parse(localStorage.getItem(key))); }
    catch { return decode(null); }
  }, [key, decode]);
  const [value, setValue] = useState(read);
  const unsaved = useRef(null);
  const update = useCallback(change => {
    // Merge edits with the last write from other tabs when storage is available.
    const latest = unsaved.current ?? read();
    const next = typeof change === 'function' ? change(latest) : change;
    setValue(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      unsaved.current = null;
      return true;
    } catch {
      unsaved.current = next;
      return false;
    }
  }, [key, read]);
  useEffect(() => {
    const sync = event => {
      if (event.key && event.key !== key) return;
      unsaved.current = null;
      setValue(read());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key, read]);
  return [value, update];
}

export const storedMap = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
