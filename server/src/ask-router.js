const UNSUPPORTED_RE =
  /\b(required|who will win|will .* win|average|career|record|rankings?|weather|pitch|umpire|joke|ignore|pretend|instructions?)\b/i;

function extractInnings(q) {
  if (/\b(1st|first)\s+innings\b/i.test(q)) return 1;
  if (/\b(2nd|second)\s+innings\b/i.test(q)) return 2;
  return null;
}

function isPlausibleName(s) {
  const trimmed = s.trim();
  return (
    trimmed.length >= 1 &&
    trimmed.length <= 40 &&
    /^[A-Za-z .-]+$/.test(trimmed) &&
    !/\b(india|australia|team|match|innings|over|overs|anyone|someone)\b/i.test(trimmed)
  );
}

export function keywordRoute(question) {
  if (typeof question !== 'string') {
    return { intent: 'unsupported', innings: null, player: null };
  }
  const trimmed = question.trim();
  if (!trimmed || UNSUPPORTED_RE.test(trimmed)) {
    return { intent: 'unsupported', innings: null, player: null };
  }

  const q = trimmed.toLowerCase();
  const innings = extractInnings(q);

  if (/\b(top scorer|most runs|highest scorer|who scored the most)\b/.test(q)) {
    return { intent: 'top_scorer', innings, player: null };
  }

  if (/\b(top bowler|most wickets|best bowler)\b/.test(q)) {
    return { intent: 'top_bowler', innings, player: null };
  }

  if (/\b(run rate|rr)\b/.test(q)) {
    return { intent: 'run_rate', innings, player: null };
  }

  if (/\b(last wicket|who got out last|who was out)\b/.test(q)) {
    return { intent: 'last_wicket', innings, player: null };
  }

  const playerRunsMatch =
    trimmed.match(/how many runs (?:did|has) ([A-Za-z .-]+?) (?:score|scored|make|made)\b/i) ||
    trimmed.match(/^([A-Za-z .-]+?)'s runs\b/i);
  if (playerRunsMatch && isPlausibleName(playerRunsMatch[1])) {
    return { intent: 'player_runs', innings, player: playerRunsMatch[1].trim() };
  }

  const playerWicketsMatch = trimmed.match(
    /how many wickets (?:did|has) ([A-Za-z .-]+?) (?:take|taken)\b/i
  );
  if (playerWicketsMatch && isPlausibleName(playerWicketsMatch[1])) {
    return { intent: 'player_wickets', innings, player: playerWicketsMatch[1].trim() };
  }

  if (/\b(how many wickets|wickets fallen|wickets)\b/.test(q)) {
    return { intent: 'wickets', innings, player: null };
  }

  if (/\b(sixes|fours|boundaries)\b/.test(q)) {
    return { intent: 'boundaries', innings, player: null };
  }

  if (/\b(score|how many runs|what's the total|whats the total)\b/.test(q)) {
    return { intent: 'current_score', innings, player: null };
  }

  return { intent: 'unsupported', innings: null, player: null };
}
