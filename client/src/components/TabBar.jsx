import { useRef } from 'react';

export const TABS = [
  { id: 'live', label: 'Live', icon: '◉' },
  { id: 'predict', label: 'Predict', icon: '◎' },
  { id: 'leaderboard', label: 'Leaderboard', icon: '🏆' },
  { id: 'chat', label: 'Chat', icon: '💬' },
  { id: 'ask', label: 'Ask', icon: '✨' },
];

export default function TabBar({ activeTab, onChange, variant = 'bottom' }) {
  const btnRefs = useRef([]);

  function handleKeyDown(e, idx) {
    let nextIdx = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % TABS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + TABS.length) % TABS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = TABS.length - 1;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      onChange(TABS[nextIdx].id);
      btnRefs.current[nextIdx]?.focus();
    }
  }

  const listClass =
    variant === 'sidebar'
      ? 'sidebar-nav'
      : variant === 'subtab'
        ? 'subtab-bar'
        : 'tab-bar';
  const btnClass =
    variant === 'sidebar'
      ? 'sidebar-btn'
      : variant === 'subtab'
        ? 'subtab-btn'
        : 'tab-btn';

  return (
    <div
      className={listClass}
      role="tablist"
      aria-label="Match sections"
    >
      {TABS.map((tab, idx) => {
        const selected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            id={variant === 'bottom' ? `tab-${tab.id}` : `tab-${variant}-${tab.id}`}
            className={btnClass}
            aria-selected={selected}
            aria-controls={`panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {variant !== 'subtab' && <span aria-hidden="true">{tab.icon}</span>}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
