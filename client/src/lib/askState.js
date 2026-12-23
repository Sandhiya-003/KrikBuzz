export const MAX_ASK_ITEMS = 20;

export function appendAskItem(items, { id, question, answer, intent }) {
  const entry = {
    id,
    question,
    answer,
    intent,
    isRefusal: intent === 'unsupported',
  };
  const next = [...items, entry];
  return next.length > MAX_ASK_ITEMS ? next.slice(-MAX_ASK_ITEMS) : next;
}
