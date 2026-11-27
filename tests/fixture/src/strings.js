/** Uppercase the first character of a string. */
export function capitalize(value) {
  if (typeof value !== 'string') throw new TypeError('capitalize expects a string');
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Collapse runs of whitespace into single spaces and trim the ends. */
export function squish(value) {
  if (typeof value !== 'string') throw new TypeError('squish expects a string');
  return value.replace(/\s+/g, ' ').trim();
}
