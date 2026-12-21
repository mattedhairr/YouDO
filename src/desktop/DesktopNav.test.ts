import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import DesktopNav from './DesktopNav';

vi.mock('./desktop.css', () => ({}));
vi.mock('../hooks/useUiPrefs', () => ({ useUiPrefs: () => [{ liquidGlass: true, legacyStyle: false }], motionAllowed: () => false }));
vi.mock('../components/CommandBar', () => ({ useAdminHold: () => ({ holding: false, handlers: {}, consumeClick: () => false }) }));

const nothing = () => {};
const render = (props: Partial<Parameters<typeof DesktopNav>[0]> = {}) => renderToStaticMarkup(createElement(DesktopNav, {
  view: 'tasks', onNavigate: nothing, onSettings: nothing, onNewTask: nothing, onOpenGuide: nothing,
  onSetTodaySubTab: nothing, onSetHubSubTab: nothing, ...props,
}));

describe('the side menu', () => {
  it('counts what is left today and fills its ring with what is done', () => {
    const html = render({ todayCount: 5, todayDone: 3 });
    expect(html).toContain('stroke-dasharray="60 100"');
    expect(html).toContain('<span class="desk-badge">2</span>');
  });

  it('shows a whole ring on a day with nothing planned, and none of it before the first task is done', () => {
    expect(render()).toContain('desk-i-ring');
    expect(render()).not.toContain('stroke-dasharray');
    expect(render({ todayCount: 4 })).not.toContain('desk-i-ring');
  });

  it('puts the dot on the open sub-list, with the late count on Backlog', () => {
    const html = render({ todaySubTab: 'backlog', backlogCount: 7 });
    expect(html).toContain('--on:1');
    expect(html).toContain('<span class="desk-badge is-late">7</span>');
    expect(render({ view: 'goals' })).not.toContain('desk-subs');
  });
});
