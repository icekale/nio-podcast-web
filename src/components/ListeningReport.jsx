import { useEffect, useState } from 'react';
import { beijingDate, LISTENING_CHANGE, listeningReport } from '../listeningStats';
import { downloadFile } from '../download';

function duration(ms) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分钟';
  if (minutes) return minutes + ' 分钟 ' + seconds % 60 + ' 秒';
  return seconds + ' 秒';
}

function reportDetails(report) {
  return [
    ['最常听的主播', report.host || '暂无主播署名'],
    ['常听时段', report.period],
    ['陪伴最久的节目', report.longest.title + ' · ' + duration(report.longest.ms)],
  ];
}

async function exportReport(report) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1380;
  const ctx = canvas.getContext('2d');
  const ink = '#102535';
  const teal = '#006f6d';
  const muted = '#4b586b';
  const write = (text, y, size, color, width = 920, right = false) => {
    ctx.fillStyle = color;
    ctx.textAlign = right ? 'right' : 'left';
    ctx.font = '600 ' + size + 'px system-ui, sans-serif';
    const chars = Array.from(text);
    while (chars.length && ctx.measureText(chars.join('')).width > width - 40) chars.pop();
    const label = chars.join('');
    ctx.fillText(label === text ? text : label + '…', right ? 1000 : 80, y);
  };
  ctx.fillStyle = '#f7fbfb';
  ctx.fillRect(0, 0, 1080, 1380);
  ctx.fillStyle = '#d9f5f3';
  ctx.fillRect(0, 0, 1080, 340);
  write('NIO Radio   /   ' + report.year + ' 年度收听报告', 112, 42, teal);
  write(duration(report.total), 246, 80, ink);
  write('最常听的专辑', 435, 36, muted);
  report.albums.forEach(([name, ms], index) => {
    const y = 515 + 78 * index;
    write(name, y, 40, ink, 610);
    write(duration(ms), y, 32, teal, 350, true);
  });
  reportDetails(report).forEach(([label, value], index) => {
    const y = 935 + 139 * index;
    write(label, y, 32, muted);
    write(value, y + 60, 40, ink);
  });
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('报告图片生成失败');
  downloadFile(blob, 'NIO-Radio-' + report.year + '.png');
}

export function ListeningReport() {
  const [year, setYear] = useState(() => beijingDate(Date.now()).slice(0, 4));
  const [report, setReport] = useState(() => listeningReport(year));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const refresh = () => setReport(listeningReport(year));
    window.addEventListener(LISTENING_CHANGE, refresh);
    window.addEventListener('storage', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener(LISTENING_CHANGE, refresh);
      window.removeEventListener('storage', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [year]);
  if (report.unavailable) return <p>浏览器存储不可用</p>;
  return <section className="listening-report" aria-label="收听统计">
    <p>本周收听 <strong>{duration(report.week)}</strong>{report.weeklyAlbum && ' · 最常听《' + report.weeklyAlbum + '》'}</p>
    <div className="list-tools">
      <select className="compact-select" aria-label="报告年份" value={year} onChange={event => {
        setYear(event.target.value);
        setReport(listeningReport(event.target.value));
        setFailed(false);
      }}>
        {report.years.map(value => <option key={value} value={value}>{value} 年度报告</option>)}
      </select>
      <strong>累计 {duration(report.total)}</strong>
    </div>
    {report.total > 0 && <>
      {report.albums.length > 0 && <>
        <h3>最常听的专辑</h3>
        <ol>{report.albums.map(([name, ms]) => <li key={name}>{name} <span>· {duration(ms)}</span></li>)}</ol>
      </>}
      {reportDetails(report).map(([label, value]) => <p key={label}><span>{label}</span>　{value}</p>)}
      <button type="button" className="secondary-button" onClick={() => {
        setFailed(false);
        exportReport(report).catch(() => setFailed(true));
      }}>保存年度报告图片</button>
      {failed && <p role="alert">无法保存图片，请重试</p>}
    </>}
    <p><span>按北京时间统计，仅保存在当前浏览器。</span></p>
  </section>;
}
