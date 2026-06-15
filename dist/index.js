// src/extractJSON.ts
function safeParseJSON(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
function findMatchingClose(text, startIndex) {
  const open = text[startIndex];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = startIndex; i < text.length; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
function repairJSON(text) {
  const noTrailingCommas = text.replace(/,\s*(?=[}\]])/g, "");
  const result1 = safeParseJSON(noTrailingCommas);
  if (result1.ok) return result1;
  const stack = [];
  let inString = false;
  let escape = false;
  for (const ch of noTrailingCommas) {
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if ((ch === "}" || ch === "]") && stack[stack.length - 1] === ch) stack.pop();
  }
  if (stack.length > 0) {
    const closing = stack.reverse().join("");
    const result2 = safeParseJSON(noTrailingCommas + closing);
    if (result2.ok) return result2;
  }
  return { ok: false };
}
function extractJSON(text) {
  const trimmed = text.trim();
  const direct = safeParseJSON(trimmed);
  if (direct.ok) return direct.value;
  const fenceRegex = /```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/g;
  let fenceMatch;
  while ((fenceMatch = fenceRegex.exec(trimmed)) !== null) {
    const candidate = fenceMatch[1].trim();
    const parsed = safeParseJSON(candidate);
    if (parsed.ok) return parsed.value;
    const repaired2 = repairJSON(candidate);
    if (repaired2.ok) return repaired2.value;
  }
  const objStart = trimmed.indexOf("{");
  const arrStart = trimmed.indexOf("[");
  const starts = [objStart, arrStart].filter((i) => i !== -1).sort((a, b) => a - b);
  for (const start of starts) {
    const closeIdx = findMatchingClose(trimmed, start);
    if (closeIdx !== -1) {
      const candidate = trimmed.slice(start, closeIdx + 1);
      const parsed = safeParseJSON(candidate);
      if (parsed.ok) return parsed.value;
      const repaired2 = repairJSON(candidate);
      if (repaired2.ok) return repaired2.value;
    } else {
      const candidate = trimmed.slice(start);
      const repaired2 = repairJSON(candidate);
      if (repaired2.ok) return repaired2.value;
    }
  }
  const repaired = repairJSON(trimmed);
  if (repaired.ok) return repaired.value;
  throw new Error("Failed to extract valid JSON from LLM output");
}

// src/validate.ts
function formatZodErrors(error) {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
    return `- Field "${path}": ${issue.message} [code: ${issue.code}]`;
  }).join("\n");
}
function buildRetryPrompt(invalidOutput, errorDescription) {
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
async function validateWithRetry(options) {
  const { schema, generate, prompt, maxRetries = 3, onRetry } = options;
  let currentPrompt = prompt;
  let lastRawOutput = "";
  let lastError = new Error("No attempts made");
  const totalAttempts = maxRetries + 1;
  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    let rawOutput;
    try {
      rawOutput = await generate(currentPrompt);
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err : new Error(String(err)),
        attempts: attempt,
        lastRawOutput
      };
    }
    lastRawOutput = rawOutput;
    let parsed;
    try {
      parsed = extractJSON(rawOutput);
    } catch (err) {
      const parseError = err instanceof Error ? err : new Error(String(err));
      lastError = parseError;
      if (attempt < totalAttempts) {
        const retryPrompt = buildRetryPrompt(
          rawOutput.slice(0, 2e3),
          `Could not parse as JSON: ${parseError.message}. Ensure the response contains only valid JSON.`
        );
        onRetry?.(attempt, parseError, retryPrompt);
        currentPrompt = retryPrompt;
        continue;
      }
      return { success: false, error: lastError, attempts: attempt, lastRawOutput: rawOutput };
    }
    const result = schema.safeParse(parsed);
    if (result.success) {
      return { success: true, data: result.data, attempts: attempt };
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
export {
  extractJSON,
  validateWithRetry
};
