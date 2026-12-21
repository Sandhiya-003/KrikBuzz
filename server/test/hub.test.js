import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHub } from '../src/hub.js';

describe('hub', () => {
  it('delivers messages to subscribers and supports unsubscribe', () => {
    const hub = createHub();
    const receivedA = [];
    const receivedB = [];

    const unsubA = hub.subscribe('demo', (m) => receivedA.push(m));
    hub.subscribe('demo', (m) => receivedB.push(m));

    hub.publish('demo', { seq: 1 });
    unsubA();
    hub.publish('demo', { seq: 2 });

    assert.deepEqual(receivedA, [{ seq: 1 }]);
    assert.deepEqual(receivedB, [{ seq: 1 }, { seq: 2 }]);
  });

  it('does not let a throwing subscriber stop other subscribers', () => {
    const hub = createHub();
    const received = [];

    hub.subscribe('demo', () => {
      throw new Error('boom');
    });
    hub.subscribe('demo', (m) => received.push(m));

    hub.publish('demo', { seq: 42 });
    assert.deepEqual(received, [{ seq: 42 }]);
  });
});
