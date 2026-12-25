import { useEffect, useRef, useState } from 'react';

export const COLLAPSE_SCROLL_DISTANCE = 48;

function readScrollY() {
  return Math.max(
    Number(window.scrollY) || 0,
    Number(document.documentElement?.scrollTop) || 0,
    Number(document.body?.scrollTop) || 0,
  );
}

function focusIsInPlayerControl() {
  const active = document.activeElement;
  if (!active || active === document.body) return false;
  if (active.closest?.('.mini-toggle')) return false;
  if (!active.closest?.('.mini-player')) return false;
  // 只认键盘聚焦：触屏点过按钮后焦点会残留，不应阻止收起
  try {
    return active.matches(':focus-visible');
  } catch {
    return true;
  }
}

/**
 * 移动端下滑收起迷你播放器、上滑恢复。
 * 页面顶部、播放器控件聚焦（播放/暂停除外）、加载中或报错时保持展开。
 */
export function useScrollCollapse({ enabled, resetKey, blocked = false }) {
  const [collapsed, setCollapsed] = useState(false);
  const blockedRef = useRef(blocked);

  useEffect(() => {
    blockedRef.current = blocked;
    if (blocked) setCollapsed(false);
  }, [blocked]);

  useEffect(() => {
    setCollapsed(false);
    if (!enabled) return undefined;
    let lastY = readScrollY();
    let travel = 0;
    const handleScroll = () => {
      const y = readScrollY();
      const delta = y - lastY;
      lastY = y;
      if (delta === 0) return;
      if (delta < 0 || y <= 0) {
        travel = 0;
        setCollapsed(false);
        return;
      }
      if (blockedRef.current || focusIsInPlayerControl()) return;
      travel += delta;
      if (travel >= COLLAPSE_SCROLL_DISTANCE) setCollapsed(true);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [enabled, resetKey]);

  return collapsed;
}
