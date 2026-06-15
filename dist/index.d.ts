import { ZodError, ZodType } from 'zod';

type GenerateFn = (prompt: string) => Promise<string>;
interface ValidateWithRetryOptions<T> {
    schema: ZodType<T>;
    generate: GenerateFn;
    prompt: string;
    maxRetries?: number;
    onRetry?: (attempt: number, error: ZodError | Error, retryPrompt: string) => void;
}
type ValidateSuccess<T> = {
    success: true;
    data: T;
    attempts: number;
};
type ValidateFailure = {
    success: false;
    error: ZodError | Error;
    attempts: number;
    lastRawOutput: string;
};
type ValidateResult<T> = ValidateSuccess<T> | ValidateFailure;

declare function validateWithRetry<T>(options: ValidateWithRetryOptions<T>): Promise<ValidateResult<T>>;

/**
 * Extracts JSON from LLM output text. Handles:
 * - Plain JSON
 * - JSON inside ```json ... ``` or ``` ... ``` markdown fences
 * - JSON embedded in surrounding explanation text
 * - Trailing commas (e.g. {"a": 1,})
 * - Unclosed brackets/braces (e.g. {"a": [1, 2)
 *
 * Throws if no valid JSON can be extracted or repaired.
 */
declare function extractJSON(text: string): unknown;

export { type GenerateFn, type ValidateFailure, type ValidateResult, type ValidateSuccess, type ValidateWithRetryOptions, extractJSON, validateWithRetry };
