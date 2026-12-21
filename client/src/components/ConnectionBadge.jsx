const LABELS = {
  live: 'Live',
  connecting: 'Connecting…',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
};

export default function ConnectionBadge({ status }) {
  const label = LABELS[status] || LABELS.offline;
  return (
    <div className={`conn-badge conn-${status}`} role="status" aria-live="polite">
      <span className="conn-dot" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
