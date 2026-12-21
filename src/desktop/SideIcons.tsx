/**
 * The side menu's icons: lucide's shapes, drawn here in parts so each can move
 * in its own way under the mouse (desktop.css, `.desk-i-*`).
 */
const svg = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

/** The ring fills as today's tasks are finished; whole when there are none. */
export function TodayIcon({ done, total }: { done: number; total: number }) {
  const share = total > 0 ? Math.round((Math.min(done, total) / total) * 100) : 100;
  return (
    <svg {...svg} className="desk-i-today">
      <circle cx="12" cy="12" r="10" opacity="0.32" />
      {share > 0 && <circle className="desk-i-ring" cx="12" cy="12" r="10" pathLength={100} strokeDasharray={share < 100 ? `${share} 100` : undefined} />}
      <path className="desk-i-tick" d="m8.5 12.2 2.4 2.4 4.6-4.8" />
    </svg>
  );
}

export function GoalsIcon() {
  return (
    <svg {...svg} className="desk-i-goals">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

export function CalendarIcon() {
  return (
    <svg {...svg} className="desk-i-cal">
      <rect x="3" y="4" width="18" height="18" rx="3" />
      <path d="M3 10h18" />
      <path className="desk-i-pins" d="M8 2v4M16 2v4" />
      {['M8 14h.01', 'M12 14h.01', 'M16 14h.01', 'M8 18h.01', 'M12 18h.01', 'M16 18h.01'].map((d, i) => (
        <path key={d} className="desk-i-day" style={{ animationDelay: `${i * 45}ms` }} d={d} />
      ))}
    </svg>
  );
}

export function HubIcon() {
  return (
    <svg {...svg} className="desk-i-hub">
      <g className="desk-i-near"><circle cx="9" cy="7" r="4" /><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /></g>
      <path className="desk-i-far" d="M16 3.1a4 4 0 0 1 0 7.8M22 21v-2a4 4 0 0 0-3-3.9" />
    </svg>
  );
}
