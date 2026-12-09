import { describe, expect, it } from 'vitest';
import { fromJson, toJson } from '../src/engine/serialize';

describe('JSON serialisation', () => {
  it('round-trips big integers, blobs, reals, NULL and look-alike text', () => {
    const rows = [[9223372036854775807n, -9007199254740993n, 2.5, null, new Uint8Array([0, 255]), '{"$int":"1"}', '']];
    expect(fromJson(toJson(rows))).toEqual(rows);
  });
});
