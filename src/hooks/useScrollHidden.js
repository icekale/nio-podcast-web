import { useEffect, useRef, useState } from 'react';

export const HIDE_SCROLL_DISTANCE = 48;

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
  if (!active.closest?.('.mini-player')) return false;
  // 只认键盘聚焦：触屏点过按钮后焦点会残留，不应阻止隐藏
  try {
    return active.matches(':focus-visible');
  } catch {
    return true;
  }
}

/**
 * 移动端下滑时隐藏迷你播放器（像 X 底部栏那样滑出屏幕）、上滑恢复。
 * 页面顶部、播放器控件键盘聚焦、加载中或报错时保持显示。
 */
export function useScrollHidden({ enabled, resetKey, blocked = false }) {
  const [hidden, setHidden] = useState(false);
  const blockedRef = useRef(blocked);

  useEffect(() => {
    blockedRef.current = blocked;
    if (blocked) setHidden(false);
  }, [blocked]);

  useEffect(() => {
    setHidden(false);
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
        setHidden(false);
        return;
      }
      if (blockedRef.current || focusIsInPlayerControl()) return;
      travel += delta;
      if (travel >= HIDE_SCROLL_DISTANCE) setHidden(true);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [enabled, resetKey]);

  return hidden;
}
