export function LoadingState() {
  return (
    <div className="card" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <div className="skeleton" style={{ width: '45%' }} />
      <div className="skeleton skeleton-lg" />
      <div className="skeleton" style={{ width: '70%' }} />
      <div className="skeleton" style={{ width: '90%' }} />
    </div>
  );
}

export function EmptyState() {
  return (
    <div className="card state-box">
      <p>The match is about to begin</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="card state-box" role="alert">
      <p>{message || 'Something went wrong.'}</p>
      {onRetry && (
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
