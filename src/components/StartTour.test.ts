import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import StartTour from './StartTour';
import WhatsNew from './WhatsNew';
import type { GoalNode } from '../types';

const noop = () => undefined;

describe('the start tour', () => {
  it('opens on a welcome under the sky, greeting by name, with Skip', () => {
    const html = renderToStaticMarkup(createElement(StartTour, {
      name: 'Rohan', tasks: [], onAddGoal: noop, onPlanToday: noop, onNavigate: noop, onStartSession: noop, onFinish: noop,
    }));
    expect(html).toContain('tour-sky');
    expect(html).toContain('Make it.');
    expect(html).toContain('Let’s set you up, Rohan');
    expect(html).toContain('>Skip<');
  });
});

describe("what's new", () => {
  const goal: GoalNode = { id: 'g1', kind: 'goal', title: 'GATE preparation', endDate: '2099-02-07', children: [], createdAt: 1 };

  it('starts on the exam card, about the nearest goal, with Show me and Next', () => {
    const html = renderToStaticMarkup(createElement(WhatsNew, {
      name: 'Rohan', goals: [goal], onNavigate: noop, onEditGoal: noop, onClose: noop,
    }));
    expect(html).toContain('Make your goal <em>an exam</em>');
    expect(html).toContain('GATE preparation');
    expect(html).toContain('7 Feb 2099');
    expect(html).toContain('Show me');
    expect(html).toContain('>Next<');
    expect(html.match(/aria-label="Card \d"/g)).toHaveLength(5);
  });

  it('has no Show me on the exam card without a goal to open', () => {
    const html = renderToStaticMarkup(createElement(WhatsNew, { goals: [], onNavigate: noop, onEditGoal: noop, onClose: noop }));
    expect(html).toContain('Your goal');
    expect(html).not.toContain('Show me');
  });

  it('skips a finished exam goal', () => {
    const finished: GoalNode = { ...goal, id: 'g0', title: 'CAT 2026', endDate: '2099-01-01', exam: { outcome: 'made' } };
    const html = renderToStaticMarkup(createElement(WhatsNew, { goals: [finished, goal], onNavigate: noop, onEditGoal: noop, onClose: noop }));
    expect(html).toContain('GATE preparation');
    expect(html).not.toContain('CAT 2026');
  });
});
