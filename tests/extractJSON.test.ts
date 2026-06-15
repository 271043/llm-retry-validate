import { describe, it, expect } from 'vitest';
import { extractJSON } from '../src/extractJSON.js';

describe('extractJSON', () => {
  it('parses a plain JSON object', () => {
    expect(extractJSON('{"name": "John", "age": 30}')).toEqual({ name: 'John', age: 30 });
  });

  it('parses a plain JSON array', () => {
    expect(extractJSON('[1, 2, 3]')).toEqual([1, 2, 3]);
  });

  it('parses JSON with surrounding whitespace', () => {
    expect(extractJSON('  {"name": "John"}  ')).toEqual({ name: 'John' });
  });

  it('extracts JSON from ```json fence', () => {
    const text = '```json\n{"name": "John"}\n```';
    expect(extractJSON(text)).toEqual({ name: 'John' });
  });

  it('extracts JSON from plain ``` fence', () => {
    const text = '```\n{"name": "John"}\n```';
    expect(extractJSON(text)).toEqual({ name: 'John' });
  });

  it('extracts JSON from text with explanation before fence', () => {
    const text =
      'Here is your result:\n```json\n{"result": 42}\n```\nLet me know if you need changes.';
    expect(extractJSON(text)).toEqual({ result: 42 });
  });

  it('extracts JSON from surrounding plain text', () => {
    const text = 'Here is your result:\n{"name": "John", "age": 30}\nI hope this helps!';
    expect(extractJSON(text)).toEqual({ name: 'John', age: 30 });
  });

  it('repairs trailing comma in object', () => {
    expect(extractJSON('{"name": "John",}')).toEqual({ name: 'John' });
  });

  it('repairs trailing comma in array', () => {
    expect(extractJSON('[1, 2, 3,]')).toEqual([1, 2, 3]);
  });

  it('repairs trailing comma in nested structure', () => {
    expect(extractJSON('{"items": [1, 2, 3,],}')).toEqual({ items: [1, 2, 3] });
  });

  it('repairs unclosed array bracket', () => {
    expect(extractJSON('{"items": [1, 2, 3')).toEqual({ items: [1, 2, 3] });
  });

  it('repairs unclosed object brace', () => {
    expect(extractJSON('{"name": "John"')).toEqual({ name: 'John' });
  });

  it('repairs both unclosed array and object', () => {
    expect(extractJSON('{"items": [1, 2')).toEqual({ items: [1, 2] });
  });

  it('handles deeply nested objects', () => {
    const json = '{"user": {"name": "John", "address": {"city": "NYC"}}}';
    expect(extractJSON(json)).toEqual({ user: { name: 'John', address: { city: 'NYC' } } });
  });

  it('handles JSON with string values containing special chars', () => {
    expect(extractJSON('{"msg": "hello, world!"}')).toEqual({ msg: 'hello, world!' });
  });

  it('handles JSON with escaped quotes in strings', () => {
    expect(extractJSON('{"msg": "say \\"hi\\""}')).toEqual({ msg: 'say "hi"' });
  });

  it('throws when text contains no JSON', () => {
    expect(() => extractJSON('this is not json at all')).toThrow('Failed to extract valid JSON');
  });

  it('throws on empty string', () => {
    expect(() => extractJSON('')).toThrow('Failed to extract valid JSON');
  });
});
