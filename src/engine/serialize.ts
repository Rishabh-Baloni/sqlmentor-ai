/** JSON has no bigint or bytes; use these when results or reports must be written as text. */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_, v) => {
    if (typeof v === 'bigint') return { $int: v.toString() };
    if (v instanceof Uint8Array) return { $blob: Array.from(v) };
    return v;
  });
}

export function fromJson(text: string): unknown {
  return JSON.parse(text, (_, v) => {
    if (v && typeof v === 'object') {
      if (typeof v.$int === 'string') return BigInt(v.$int);
      if (Array.isArray(v.$blob)) return new Uint8Array(v.$blob);
    }
    return v;
  });
}
