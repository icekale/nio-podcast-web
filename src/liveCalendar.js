function utc(time) {
  return new Date(time).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeText(value) {
  return String(value).replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');
}

// iCalendar lines are limited to 75 UTF-8 bytes, including the continuation space.
function fold(line) {
  const encoder = new TextEncoder();
  let bytes = 0;
  let result = '';
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

export function liveCalendar({ id, title, start, end }, now = Date.now()) {
  const summary = escapeText('NIO Radio · ' + title);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NIO Radio Web//Live//ZH',
    'BEGIN:VEVENT', 'UID:' + escapeText(id) + '-' + start + '@nio.k4le.top',
    'DTSTAMP:' + utc(now), 'DTSTART:' + utc(start),
    ...(end > start ? ['DTEND:' + utc(end)] : []),
    'SUMMARY:' + summary, 'URL:https://nio.k4le.top/',
    'BEGIN:VALARM', 'ACTION:DISPLAY', start - now > 600000 ? 'TRIGGER:-PT10M' : 'TRIGGER:PT0S',
    'DESCRIPTION:' + summary, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '',
  ];
  return lines.map(fold).join('\r\n');
}

export function broadcastTime(start, now = Date.now()) {
  const time = new Date(start + 28800000).toISOString();
  const today = new Date(now + 28800000).toISOString().slice(0, 10);
  const day = time.slice(0, 10) === today ? '今天' : time.slice(5, 10).replace('-', '/');
  return day + ' ' + time.slice(11, 16) + ' 开播';
}
