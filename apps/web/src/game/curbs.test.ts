import { describe, expect, it } from 'vitest';
import { subtractSpans } from './scene';

describe('meio-fio', () => {
  it('corta a guia onde outra rua cruza', () => {
    expect(subtractSpans(0, 100, [[20, 30], [60, 70]])).toEqual([[0, 20], [30, 60], [70, 100]]);
    expect(subtractSpans(0, 10, [[-5, 3], [8, 20]])).toEqual([[3, 8]]);
    expect(subtractSpans(0, 10, [[-1, 11]])).toEqual([]);
  });
});
