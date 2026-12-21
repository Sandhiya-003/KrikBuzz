import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateChatText } from '../src/moderation.js';

describe('chat message validation', () => {
  it('rejects non-string, empty, whitespace-only, 281 chars, and control characters', () => {
    assert.equal(validateChatText(123).ok, false);
    assert.equal(validateChatText('').ok, false);
    assert.equal(validateChatText('   ').ok, false);
    assert.equal(validateChatText('a'.repeat(281)).ok, false);
    assert.equal(validateChatText('hello\x00world').ok, false);
    assert.equal(validateChatText('hello\x07world').ok, false);
  });

  it('accepts 280 characters and trims whitespace', () => {
    const res280 = validateChatText('a'.repeat(280));
    assert.equal(res280.ok, true);
    assert.equal(res280.text.length, 280);

    const trimmed = validateChatText('  What a six!  ');
    assert.equal(trimmed.ok, true);
    assert.equal(trimmed.text, 'What a six!');
  });
});
