function formatChip(b) {
  if (b.wicket) {
    return { text: 'W', sr: 'wicket', cls: 'chip-wicket' };
  }
  if (b.extra_type === 'wide') {
    const extra = b.runs - 1;
    return {
      text: extra > 0 ? `Wd+${extra}` : 'Wd',
      sr: `wide, ${b.runs} ${b.runs === 1 ? 'run' : 'runs'}`,
      cls: '',
    };
  }
  if (b.extra_type === 'noball') {
    const bat = b.runs - 1;
    return {
      text: bat > 0 ? `Nb+${bat}` : 'Nb',
      sr: `no ball, ${b.runs} ${b.runs === 1 ? 'run' : 'runs'}`,
      cls: '',
    };
  }
  if (b.runs === 4) return { text: '4', sr: 'four', cls: 'chip-four' };
  if (b.runs === 6) return { text: '6', sr: 'six', cls: 'chip-six' };
  return {
    text: String(b.runs),
    sr: `${b.runs} ${b.runs === 1 ? 'run' : 'runs'}`,
    cls: '',
  };
}

export default function OverChips({ deliveries, recentOvers = [] }) {
  if (!deliveries || deliveries.length === 0) return null;
  const overNum = deliveries[0].over + 1;
  const bowler = deliveries[deliveries.length - 1].bowler;

  return (
    <section className="card" aria-label={`This over: ${overNum}`}>
      <div className="over-row">
        <span className="over-label">
          Over {overNum} · {bowler}:
        </span>
        {deliveries.map((b) => {
          const chip = formatChip(b);
          return (
            <span key={b.seq} className={`chip ${chip.cls}`}>
              <span aria-hidden="true">{chip.text}</span>
              <span className="sr-only">{chip.sr}</span>
            </span>
          );
        })}
      </div>

      {recentOvers.length > 0 && (
        <div className="recent-overs">
          <span className="over-label">Recent overs:</span>
          {recentOvers.map((o) => (
            <span key={o.over} className="recent-over-pill">
              Ov {o.over}: {o.runs}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
