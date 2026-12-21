import { calculateCost } from '../../ai/reviewer';

describe('calculateCost', () => {
  it.each([
    ['claude-haiku-4-5-20251001', 6],
    ['us.anthropic.claude-haiku-4-5-20251001-v1:0', 6],
    ['claude-sonnet-4-6', 18],
    ['global.anthropic.claude-opus-4-6-v1', 30],
  ])('prices %s by model family', (model, dollars) => {
    expect(calculateCost(1_000_000, 1_000_000, model)).toBeCloseTo(dollars);
  });
});
