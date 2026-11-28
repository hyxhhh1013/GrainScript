# LLM Providers & Local Ollama

GrainScript speaks the standard OpenAI `chat/completions` protocol and supports **per-role model routing** (`Writer`, `Verifier`, `Refiner`, `Planner`) so you can pair different models for independent cross-checking.

## Quick Configuration Presets

### DeepSeek (Default)

```bash
DEEPSEEK_API_KEY=sk-your-deepseek-key
DEEPSEEK_MODEL=deepseek-v4-flash
```

### OpenAI / OpenRouter / SiliconFlow

```bash
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=sk-your-openai-key
OPENAI_MODEL=gpt-4o
```

> GrainScript automatically normalizes `/chat/completions` suffixes and omits DeepSeek-specific fields (such as `thinking`) on non-DeepSeek endpoints.

### Local Ollama / vLLM (100% Private)

```bash
OPENAI_BASE_URL=http://localhost:11434/v1
OPENAI_API_KEY=ollama
OPENAI_MODEL=qwen2.5:14b
```

When running GrainScript inside Docker while Ollama runs on the host machine, use `http://host.docker.internal:11434/v1`.

## Independent Verifier Model

To avoid a model reviewing its own hallucinations, assign a separate provider to the `Verifier` and `Planner` roles:

```bash
# Option A: Zhipu GLM
ZHIPU_API_KEY=your-zhipu-key
ZHIPU_MODEL=glm-4-plus

# Option B: Any second OpenAI-compatible endpoint
VERIFIER_BASE_URL=https://openrouter.ai/api/v1
VERIFIER_API_KEY=sk-or-your-key
VERIFIER_MODEL=anthropic/claude-3.5-sonnet
```

## Multi-Key Rotation & Hot Reload

- Add numbered environment variables (`DEEPSEEK_API_KEY_2`, `DEEPSEEK_API_KEY_3`, up to `_10`) to enable round-robin rate-limit smoothing.
- Administrators can also manage encrypted keys and role mappings dynamically in **`/admin/settings`** (hot-reloaded every 30 seconds without restart).
