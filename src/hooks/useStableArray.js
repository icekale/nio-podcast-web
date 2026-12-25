import { useLayoutEffect, useRef } from 'react';

export function sameArrayItems(previous, next) {
  if (previous === next) return true;
  if (!Array.isArray(previous) || !Array.isArray(next) || previous.length !== next.length) return false;
  for (let index = 0; index < previous.length; index += 1) {
    if (previous[index] !== next[index]) return false;
  }
  return true;
}

export function useStableArray(next) {
  const previousRef = useRef(next);
  // oxlint-disable-next-line react/refs
  const stable = sameArrayItems(previousRef.current, next) ? previousRef.current : next;
  useLayoutEffect(() => {
    previousRef.current = stable;
  });
  return stable;
}
