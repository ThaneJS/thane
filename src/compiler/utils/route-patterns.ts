/** What the build knows of a route's pattern, as the router reads it (src/runtime/router.ts) */

/** Whether a pattern stands for more than one address: `/users/:id`, `/docs/*` */
export const hasParameters = (pattern: string): boolean => /\/(?::|\*$)/.test(pattern);

const partsMatch = (wanted: readonly string[], parts: readonly string[]): boolean =>
  wanted.every((part, i) => part.startsWith(':') || part === parts[i]);

/**
 * The pattern of the route that an address opens: an exact one before one with parameters, and that before the one of
 * the nearest folder it is in.
 */
export const patternOf = (path: string, patterns: readonly string[]): string | undefined => {
  if (patterns.includes(path) && !hasParameters(path)) return path;
  const parts = path.split('/');
  const split = patterns.map((pattern) => ({ pattern, wanted: pattern.split('/') }));
  const whole = split.find(
    ({ wanted }) => wanted.at(-1) !== '*' && wanted.length === parts.length && partsMatch(wanted, parts),
  );
  if (whole) return whole.pattern;
  return split
    .filter(
      ({ wanted }) =>
        wanted.at(-1) === '*' && wanted.length - 1 <= parts.length && partsMatch(wanted.slice(0, -1), parts),
    )
    .sort((a, b) => b.wanted.length - a.wanted.length)[0]?.pattern;
};

/** What a pattern's parameters are at an address that it has */
export const paramsAt = (pattern: string, address: string): Record<string, string> => {
  const parts = address.split('/').map(decodeURIComponent);
  return Object.fromEntries(
    pattern.split('/').flatMap((part, i): [string, string][] => {
      if (part === '*') return [['*', parts.slice(i).join('/')]];
      return part.startsWith(':') ? [[part.slice(1), parts[i]!]] : [];
    }),
  );
};
