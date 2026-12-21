import { query } from './db.js';
import { fingerprint } from './commentary-logic.js';

export function createCommentaryCache({ queryFn = query } = {}) {
  const map = new Map();

  async function load() {
    const { rows } = await queryFn('SELECT fingerprint, text FROM commentary_cache');
    map.clear();
    for (const r of rows) {
      map.set(r.fingerprint, r.text);
    }
  }

  function get(position, delivery) {
    const fp = fingerprint(position, delivery);
    return map.get(fp) ?? null;
  }

  function put(position, delivery, text) {
    const fp = fingerprint(position, delivery);
    map.set(fp, text);
    Promise.resolve(
      queryFn(
        `INSERT INTO commentary_cache (fingerprint, position, text)
         VALUES ($1, $2, $3)
         ON CONFLICT (fingerprint) DO NOTHING`,
        [fp, position, text]
      )
    ).catch((err) => {
      console.error('Commentary cache insert failed:', err);
    });
  }

  return {
    load,
    get,
    put,
    get size() {
      return map.size;
    },
  };
}

const cache = createCommentaryCache();
export default cache;
