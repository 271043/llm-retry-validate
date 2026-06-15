import { describe, it, expect, vi } from 'vitest';
import { z, ZodError } from 'zod';
import { validateWithRetry } from '../src/validate.js';

const schema = z.object({
  name: z.string(),
  age: z.number().int().positive(),
});

describe('validateWithRetry', () => {
  it('returns success on first attempt', async () => {
    const generate = vi.fn().mockResolvedValueOnce('{"name": "John", "age": 30}');

    const result = await validateWithRetry({ schema, generate, prompt: 'test' });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ name: 'John', age: 30 });
      expect(result.attempts).toBe(1);
    }
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith('test');
  });

  it('retries on validation failure and succeeds', async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce('{"name": "John", "age": "thirty"}')
      .mockResolvedValueOnce('{"name": "John", "age": 30}');

    const onRetry = vi.fn();

    const result = await validateWithRetry({ schema, generate, prompt: 'test', onRetry });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ name: 'John', age: 30 });
      expect(result.attempts).toBe(2);
    }
    expect(generate).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(ZodError), expect.any(String));
  });

  it('retry prompt contains the invalid JSON and specific field errors', async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce('{"name": "John", "age": "thirty"}')
      .mockResolvedValueOnce('{"name": "John", "age": 30}');

    let capturedRetryPrompt = '';
    const onRetry = vi.fn((_attempt: number, _error: unknown, retryPrompt: string) => {
      capturedRetryPrompt = retryPrompt;
    });

    await validateWithRetry({ schema, generate, prompt: 'test', onRetry });

    expect(capturedRetryPrompt).toContain('INVALID OUTPUT');
    expect(capturedRetryPrompt).toContain('ERRORS TO FIX');
    expect(capturedRetryPrompt).toContain('"age"');
    expect(capturedRetryPrompt).toContain('Expected number, received string');
  });

  it('returns failure after max retries exceeded', async () => {
    const generate = vi.fn().mockResolvedValue('{"name": "John", "age": "wrong"}');

    const result = await validateWithRetry({
      schema,
      generate,
      prompt: 'test',
      maxRetries: 2,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.attempts).toBe(3); // 1 initial + 2 retries
      expect(result.error).toBeInstanceOf(ZodError);
      expect(result.lastRawOutput).toBe('{"name": "John", "age": "wrong"}');
    }
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it('uses default maxRetries=3 (4 total attempts)', async () => {
    const generate = vi.fn().mockResolvedValue('{"name": "John", "age": "wrong"}');

    const result = await validateWithRetry({ schema, generate, prompt: 'test' });

    expect(result.success).toBe(false);
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it('handles JSON wrapped in markdown fence', async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce('```json\n{"name": "John", "age": 30}\n```');

    const result = await validateWithRetry({ schema, generate, prompt: 'test' });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ name: 'John', age: 30 });
    }
  });

  it('retries when LLM output cannot be parsed as JSON', async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce('not json at all')
      .mockResolvedValueOnce('{"name": "John", "age": 30}');

    const onRetry = vi.fn();

    const result = await validateWithRetry({ schema, generate, prompt: 'test', onRetry });

    expect(result.success).toBe(true);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error), expect.any(String));
  });

  it('returns failure immediately when generate throws', async () => {
    const generate = vi.fn().mockRejectedValueOnce(new Error('API rate limit'));

    const result = await validateWithRetry({ schema, generate, prompt: 'test' });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.message).toBe('API rate limit');
      expect(result.attempts).toBe(1);
    }
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('calls onRetry with incrementing attempt numbers', async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce('{"name": 1, "age": "bad"}')
      .mockResolvedValueOnce('{"name": "John", "age": "still bad"}')
      .mockResolvedValueOnce('{"name": "John", "age": 30}');

    const attempts: number[] = [];
    const onRetry = vi.fn((attempt: number) => attempts.push(attempt));

    const result = await validateWithRetry({
      schema,
      generate,
      prompt: 'test',
      maxRetries: 3,
      onRetry,
    });

    expect(result.success).toBe(true);
    expect(attempts).toEqual([1, 2]);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it('second generate call receives the retry prompt (not the original)', async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce('{"name": "John", "age": "bad"}')
      .mockResolvedValueOnce('{"name": "John", "age": 30}');

    await validateWithRetry({ schema, generate, prompt: 'original prompt' });

    const firstCall = generate.mock.calls[0][0] as string;
    const secondCall = generate.mock.calls[1][0] as string;
    expect(firstCall).toBe('original prompt');
    expect(secondCall).not.toBe('original prompt');
    expect(secondCall).toContain('ERRORS TO FIX');
  });

  it('infers output type from schema', async () => {
    const strictSchema = z.object({
      id: z.number(),
      tags: z.array(z.string()),
    });

    const generate = vi.fn().mockResolvedValueOnce('{"id": 1, "tags": ["a", "b"]}');
    const result = await validateWithRetry({ schema: strictSchema, generate, prompt: 'test' });

    if (result.success) {
      const _id: number = result.data.id;
      const _tags: string[] = result.data.tags;
      expect(_id).toBe(1);
      expect(_tags).toEqual(['a', 'b']);
    } else {
      expect.fail('expected success');
    }
  });

  it('reports lastRawOutput on max retries exceeded', async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce('first bad output')
      .mockResolvedValueOnce('second bad output')
      .mockResolvedValueOnce('third bad output');

    const result = await validateWithRetry({
      schema,
      generate,
      prompt: 'test',
      maxRetries: 2,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.lastRawOutput).toBe('third bad output');
    }
  });
});
