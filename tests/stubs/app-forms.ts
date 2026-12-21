import { parse } from 'devalue';
import type { ActionResult } from '$app/forms';

export function enhance() {
  return { destroy() {} };
}

// SvelteKit's own deserialize: JSON first, then devalue for the action data.
export function deserialize(result: string): ActionResult {
  const parsed = JSON.parse(result) as { data?: string };
  if (parsed.data) {
    parsed.data = parse(parsed.data) as never;
  }
  return parsed as ActionResult;
}
