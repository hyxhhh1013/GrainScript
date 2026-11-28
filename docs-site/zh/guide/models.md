# 多模型接入与本地 Ollama

GrainScript 底层采用标准 OpenAI `chat/completions` 协议，并支持为 **`Writer` / `Verifier` / `Refiner` / `Planner`** 四个角色分配不同模型实现真正意义上的跨模型独立核查。

## 常见厂商配置速查

### DeepSeek（默认）

```bash
DEEPSEEK_API_KEY=sk-your-deepseek-key
DEEPSEEK_MODEL=deepseek-v4-flash
```

### OpenAI / OpenRouter / 硅基流动

```bash
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=sk-your-openai-key
OPENAI_MODEL=gpt-4o
```

> 系统会自动规范化 `/chat/completions` 后缀，并在非 DeepSeek 官方端点自动省略 DeepSeek 专有 `thinking` 参数，避免 400 报错。

### 本地 Ollama / vLLM（完全私有化）

```bash
OPENAI_BASE_URL=http://localhost:11434/v1
OPENAI_API_KEY=ollama
OPENAI_MODEL=qwen2.5:14b
```

如果 GrainScript 运行在 Docker 容器内而 Ollama 运行在宿主机上，请使用 `http://host.docker.internal:11434/v1`。

## 配置独立核查模型（Verifier）

让另一个模型充当独立审稿人核查引用与过度推论：

```bash
# 方式 A：智谱 GLM
ZHIPU_API_KEY=your-zhipu-key
ZHIPU_MODEL=glm-4-plus

# 方式 B：任意第二家 OpenAI-Compatible 端点
VERIFIER_BASE_URL=https://openrouter.ai/api/v1
VERIFIER_API_KEY=sk-or-your-key
VERIFIER_MODEL=anthropic/claude-3.5-sonnet
```

## 多 Key 轮转与后台热加载

- 可配置 `DEEPSEEK_API_KEY_2` … `DEEPSEEK_API_KEY_10` 缓解上游 429 限流；
- 管理员也可在 **`/admin/settings`** 动态修改加密 Key 与角色模型路由，约 30 秒热生效无需重启。
