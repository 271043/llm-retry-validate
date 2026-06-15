function safeParseJSON(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/**
 * Finds the index of the matching close bracket/brace for the one at startIndex.
 * Returns -1 if no match found (i.e. bracket is unclosed).
 */
function findMatchingClose(text: string, startIndex: number): number {
  const open = text[startIndex];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = startIndex; i < text.length; i++) {
    const ch = text[i];
    if (escape) { escape = false; continue; }
    if (ch === '\\' && inString) { escape = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }

  return -1;
}

/**
 * Attempts to repair common JSON issues:
 * 1. Trailing commas before } or ]
 * 2. Unclosed brackets/braces
 */
function repairJSON(text: string): { ok: true; value: unknown } | { ok: false } {
  const noTrailingCommas = text.replace(/,\s*(?=[}\]])/g, '');

  const result1 = safeParseJSON(noTrailingCommas);
  if (result1.ok) return result1;

  // Walk the string tracking open/close bracket depth to find missing closers
  const stack: string[] = [];
  let inString = false;
  let escape = false;

  for (const ch of noTrailingCommas) {
    if (escape) { escape = false; continue; }
    if (ch === '\\' && inString) { escape = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if ((ch === '}' || ch === ']') && stack[stack.length - 1] === ch) stack.pop();
  }

  if (stack.length > 0) {
    const closing = stack.reverse().join('');
    const result2 = safeParseJSON(noTrailingCommas + closing);
    if (result2.ok) return result2;
  }

  return { ok: false };
}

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
export function extractJSON(text: string): unknown {
  const trimmed = text.trim();

  // 1. Try direct parse
  const direct = safeParseJSON(trimmed);
  if (direct.ok) return direct.value;

  // 2. Try markdown fences (```json or ```)
  const fenceRegex = /```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/g;
  let fenceMatch: RegExpExecArray | null;
  while ((fenceMatch = fenceRegex.exec(trimmed)) !== null) {
    const candidate = fenceMatch[1].trim();
    const parsed = safeParseJSON(candidate);
    if (parsed.ok) return parsed.value;
    const repaired = repairJSON(candidate);
    if (repaired.ok) return repaired.value;
  }

  // 3. Find first JSON object/array in text (prefer whichever starts earlier)
  const objStart = trimmed.indexOf('{');
  const arrStart = trimmed.indexOf('[');

  const starts = [objStart, arrStart]
    .filter((i) => i !== -1)
    .sort((a, b) => a - b);

  for (const start of starts) {
    const closeIdx = findMatchingClose(trimmed, start);
    if (closeIdx !== -1) {
      const candidate = trimmed.slice(start, closeIdx + 1);
      const parsed = safeParseJSON(candidate);
      if (parsed.ok) return parsed.value;
      const repaired = repairJSON(candidate);
      if (repaired.ok) return repaired.value;
    } else {
      // Unclosed — try to repair the rest of the text from this point
      const candidate = trimmed.slice(start);
      const repaired = repairJSON(candidate);
      if (repaired.ok) return repaired.value;
    }
  }

  // 4. Last resort: try repair on entire text
  const repaired = repairJSON(trimmed);
  if (repaired.ok) return repaired.value;

  throw new Error('Failed to extract valid JSON from LLM output');
}
