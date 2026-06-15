import type { ZodType, ZodError } from 'zod';

export type GenerateFn = (prompt: string) => Promise<string>;

export interface ValidateWithRetryOptions<T> {
  schema: ZodType<T>;
  generate: GenerateFn;
  prompt: string;
  maxRetries?: number;
  onRetry?: (attempt: number, error: ZodError | Error, retryPrompt: string) => void;
}

export type ValidateSuccess<T> = {
  success: true;
  data: T;
  attempts: number;
};

export type ValidateFailure = {
  success: false;
  error: ZodError | Error;
  attempts: number;
  lastRawOutput: string;
};

export type ValidateResult<T> = ValidateSuccess<T> | ValidateFailure;
