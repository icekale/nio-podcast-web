export function CatalogNotice({ stale = false, refreshing = false, catalogError = null, onRetry }) {
  if (!stale && !refreshing && !catalogError) return null;
  const message = refreshing ? '正在刷新目录…' : catalogError ? '目录刷新失败，继续使用缓存内容' : '显示的是上次缓存的目录';
  return (
    <div className="notice-bar" role={catalogError ? 'alert' : 'status'}>
      <span className="notice-bar-message">{message}</span>
      <button type="button" onClick={onRetry}>{refreshing ? '刷新中' : '刷新目录'}</button>
    </div>
  );
}
