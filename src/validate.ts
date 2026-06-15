import type { ZodError } from 'zod';
import type { ValidateWithRetryOptions, ValidateResult } from './types.js';
import { extractJSON } from './extractJSON.js';

function formatZodErrors(error: ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `- Field "${path}": ${issue.message} [code: ${issue.code}]`;
    })
    .join('\n');
}

function buildRetryPrompt(invalidOutput: string, errorDescription: string): string {
  return `Your previous JSON output has errors. Fix them and return the corrected JSON.

INVALID OUTPUT:
\`\`\`json
${invalidOutput}
\`\`\`

ERRORS TO FIX:
${errorDescription}

INSTRUCTIONS:
- Fix only the fields listed above
- Return the complete corrected JSON (include all fields, not just the changed ones)
- Return only raw JSON with no explanation, no markdown fences, no additional text`;
}

export async function validateWithRetry<T>(
  options: ValidateWithRetryOptions<T>,
): Promise<ValidateResult<T>> {
  const { schema, generate, prompt, maxRetries = 3, onRetry } = options;

  let currentPrompt = prompt;
  let lastRawOutput = '';
  let lastError: ZodError | Error = new Error('No attempts made');
  const totalAttempts = maxRetries + 1;

  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    let rawOutput: string;

    try {
      rawOutput = await generate(currentPrompt);
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err : new Error(String(err)),
        attempts: attempt,
        lastRawOutput,
      };
    }

    lastRawOutput = rawOutput;

    let parsed: unknown;
    try {
      parsed = extractJSON(rawOutput);
    } catch (err) {
      const parseError = err instanceof Error ? err : new Error(String(err));
      lastError = parseError;

      if (attempt < totalAttempts) {
        const retryPrompt = buildRetryPrompt(
          rawOutput.slice(0, 2000),
          `Could not parse as JSON: ${parseError.message}. Ensure the response contains only valid JSON.`,
        );
        onRetry?.(attempt, parseError, retryPrompt);
        currentPrompt = retryPrompt;
        continue;
      }

      return { success: false, error: lastError, attempts: attempt, lastRawOutput: rawOutput };
    }

    const result = schema.safeParse(parsed);

    if (result.success) {
      return { success: true, data: result.data as T, attempts: attempt };
    }

    lastError = result.error;

    if (attempt < totalAttempts) {
      const invalidJsonStr = JSON.stringify(parsed, null, 2);
      const retryPrompt = buildRetryPrompt(invalidJsonStr, formatZodErrors(result.error));
      onRetry?.(attempt, result.error, retryPrompt);
      currentPrompt = retryPrompt;
    }
  }

  return { success: false, error: lastError, attempts: totalAttempts, lastRawOutput };
}
