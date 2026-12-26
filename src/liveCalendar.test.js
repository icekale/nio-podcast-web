import { expect, it } from 'vitest';
import { broadcastTime, liveCalendar } from './liveCalendar';

it('formats Beijing previews and escapes and folds UTC calendar reminders without splitting Unicode', () => {
  const start = Date.parse('2026-12-27T00:30:00+08:00');
  const now = start - 3600000;
  expect(broadcastTime(start, now)).toBe('12/27 00:30 开播');
  expect(broadcastTime(start, start - 1)).toBe('今天 00:30 开播');
  const title = '现场🎧'.repeat(40) + ',;\r\n嘉宾';
  const data = liveCalendar({ id: 8, title, start, end: start + 3600000 }, now);
  expect(data.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75)).toBe(true);
  const unfolded = data.replace(/\r\n /g, '');
  expect(unfolded).toContain('DTSTART:20261226T163000Z\r\nDTEND:20261226T173000Z');
  expect(unfolded).toContain('TRIGGER:-PT10M');
  expect(unfolded).toContain('现场🎧'.repeat(40) + '\\,\\;\\n嘉宾');
  const imminent = liveCalendar({ id: 8, title, start }, start - 60000);
  expect(imminent).not.toContain('DTEND:');
  expect(imminent).toContain('TRIGGER:PT0S');
});
