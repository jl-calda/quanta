/**
 * Mount-gap key buffer for type-to-start.
 *
 * The first canvas keystroke creates a math region and its MathLive field
 * mounts asynchronously (React render + effect + focus). A fast typist's
 * characters 2..n land in that gap on the region div, where they would be
 * lost. `EditorKeyboard` buffers them here; the mounting `MathField` drains
 * the queue and replays it through MathLive's `typedText` command with
 * synthetic keystrokes, so inline shortcuts (`:`→`:=`, upright units) fire
 * exactly as if the characters had been typed into the field.
 */

let queue: string[] = [];

export function bufferPendingKey(key: string): void {
  queue.push(key);
}

/** Take and clear the buffered keys (called by the mounting field). */
export function drainPendingKeys(): string {
  const text = queue.join("");
  queue = [];
  return text;
}
