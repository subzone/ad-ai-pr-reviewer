# Choosing a Model

Start with Sonnet in per-file mode. Change it when you have seen a few reviews on your own code: we have not published accuracy benchmarks, so your own pull requests are the best test.

| Model | `aiModel` | When to choose it |
|---|---|---|
| Sonnet 4.6 | `claude-sonnet-4-6` | Default. Balance of depth and cost |
| Haiku 4.5 | `claude-haiku-4-5-20251001` | Many small pull requests, lowest cost |
| Opus 4.6 | `claude-opus-4-6` | Code where a missed problem is expensive |

## What a review costs

| Depth | Haiku 4.5 | Sonnet 4.6 | Opus 4.6 |
|---|---:|---:|---:|
| Standard | $0.008 | $0.024 | $0.040 |
| Per file | $0.021 | $0.064 | $0.107 |
| Per file, 2 specialists | $0.039 | $0.118 | $0.196 |

Estimate for one review of 5 files and 300 changed lines, in US dollars. It assumes about 12 tokens per changed line, 400 output tokens per AI call and [Anthropic list prices](https://platform.claude.com/docs/en/about-claude/pricing) in December 2026. Every push to a pull request runs a new review. Try your own numbers in the [cost estimator](https://subzone.github.io/ad-ai-pr-reviewer/#cost), and read `ReviewEstimatedCost` after a run for the figure for that review.

Two settings change cost more than the model does:

- **Depth.** Specialists add one AI call per file, each.
- **Size.** `aiMaxFiles` and `aiMaxDiffLines` cap what is sent.

## Use a stronger model only where it matters

The simplest reliable way is two pipelines: one with Opus as the build validation policy for `main`, one with Haiku for other branches. Policies also accept path filters, so you can run a deeper review only for folders such as `/src/payments/*`.

## Model names by provider

| `aiProvider` | What to put in `aiModel` |
|---|---|
| `anthropic`, `vertex` | The names above. Check Vertex AI Model Garden for the exact version |
| `bedrock` | An inference profile ID, such as `global.anthropic.claude-sonnet-4-6` or `eu.anthropic.claude-sonnet-4-6` |
| `azure`, `azure-openai` | Your deployment name |
| `litellm` | The model name your proxy exposes |
| `googleai`, `githubmodels` | A model ID from that provider |

Prices differ between providers. `ReviewEstimatedCost` uses Anthropic list prices, so ignore it for non-Claude models.

## Check for retirements

Providers retire models. Anthropic lists dates on its [deprecations page](https://platform.claude.com/docs/en/about-claude/model-deprecations). In December 2026 it gave February 2027 as the earliest date for Sonnet 4.6 and Opus 4.6, so test a newer model before then. Turn `aiEnableReasoning` off when you try one: it uses a setting that some newer models do not accept.
