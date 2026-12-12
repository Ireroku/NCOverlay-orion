const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function get<T extends unknown>(
  target: any,
  paths?: string | string[]
): T | undefined {
  if (paths) {
    if (typeof paths === 'string') {
      paths = paths.split('.')
    }

    for (const p of paths) {
      if (FORBIDDEN_KEYS.has(p) || target == null) {
        return undefined
      }

      try {
        target = target[p]
      } catch {
        return undefined
      }
    }
  }

  return target
}
