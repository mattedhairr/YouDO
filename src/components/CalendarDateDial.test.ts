import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CalendarDateDial from './CalendarDateDial';

describe('Calendar date dial', () => {
  it('keeps the tab swipe out of the dates and their arrows, where a drag changes the day', () => {
    const html = renderToStaticMarkup(createElement(CalendarDateDial, { value: '2026-12-13', today: '2026-12-13', onChange: () => {}, monthOpen: false, onToggleMonth: () => {} }));
    const row = html.slice(html.indexOf('calendar-dial-row'));
    expect(html).toMatch(/class="[^"]*\bcalendar-dial-row\b[^"]*\bno-swipe\b/);
    for (const part of ['Previous day', 'calendar-dial-window', 'Next day']) expect(row).toContain(part);
  });
});
