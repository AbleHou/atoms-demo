export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresApiKey: boolean;
  note: string;
}

export const MODEL_PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1",
    suggestedModels: ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "o3-mini"],
    requiresApiKey: true,
    note: "官方 OpenAI API",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    suggestedModels: ["deepseek-chat", "deepseek-reasoner"],
    requiresApiKey: true,
    note: "支持 deepseek-reasoner 思考过程流式展示",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "anthropic/claude-sonnet-4",
    suggestedModels: [
      "anthropic/claude-sonnet-4",
      "google/gemini-2.5-pro",
      "openai/gpt-4.1",
      "deepseek/deepseek-r1",
    ],
    requiresApiKey: true,
    note: "一站式聚合 Claude / Gemini / GPT / DeepSeek",
  },
  {
    id: "ollama",
    label: "Ollama (Local)",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5-coder:14b",
    suggestedModels: [
      "qwen2.5-coder:14b",
      "qwen3:14b",
      "deepseek-r1:14b",
      "llama3.1:8b",
    ],
    requiresApiKey: false,
    note: "本地模型服务，API Key 可填 ollama",
  },
  {
    id: "siliconflow",
    label: "SiliconFlow / 硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "deepseek-ai/DeepSeek-V3",
    suggestedModels: [
      "deepseek-ai/DeepSeek-V3",
      "deepseek-ai/DeepSeek-R1",
      "Qwen/Qwen2.5-Coder-32B-Instruct",
    ],
    requiresApiKey: true,
    note: "国内高速 OpenAI 兼容端点",
  },
  {
    id: "custom",
    label: "自定义 OpenAI 兼容服务",
    baseUrl: "",
    defaultModel: "",
    suggestedModels: [],
    requiresApiKey: true,
    note: "兼容 LiteLLM / OneAPI / NewAPI / vLLM / 任意代理网关",
  },
];
