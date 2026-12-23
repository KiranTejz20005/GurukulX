import { percent } from './progress';

describe('percent', () => {
  it('is 100 only when every lesson is done', () => {
    expect(percent(199, 200)).toBe(99); // 99.5 would round up
    expect(percent(200, 200)).toBe(100);
  });
  it('rounds in between and handles an empty course', () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(2, 3)).toBe(67);
    expect(percent(0, 0)).toBe(0);
  });
});
