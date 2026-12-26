"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Loader2,
  Plus,
  Sparkles,
  Star,
  Trash2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import type { PublicModelConfig } from "@/lib/types";
import { MODEL_PROVIDER_PRESETS } from "@/lib/presets";
import { cn } from "@/lib/utils";

interface ModelConfigModalProps {
  open: boolean;
  onClose: () => void;
  models: PublicModelConfig[];
  onModelsChanged: () => Promise<void>;
}

interface FormState {
  id: string | null;
  name: string;
  providerPreset: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  maxSteps: number;
  systemPrompt: string;
  isDefault: boolean;
}

const EMPTY_FORM: FormState = {
  id: null,
  name: "OpenAI GPT-4.1",
  providerPreset: "openai",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4.1",
  temperature: 0.3,
  maxTokens: 0,
  maxSteps: 50,
  systemPrompt: "",
  isDefault: true,
};

function isFormValidForSave(f: FormState): boolean {
  const name = f.name.trim();
  const model = f.model.trim();
  const baseUrl = f.baseUrl.trim();
  if (!name || name.length > 80) return false;
  if (!model || model.length > 160) return false;
  if (!baseUrl) return false;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
  } catch {
    return false;
  }
  const temp = Number(f.temperature);
  const maxTokens = Number(f.maxTokens);
  const maxSteps = Number(f.maxSteps);
  if (!Number.isFinite(temp) || temp < 0 || temp > 2) return false;
  if (!Number.isInteger(maxTokens) || maxTokens < 0 || maxTokens > 128000) {
    return false;
  }
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 100) {
    return false;
  }
  // For a brand-new config whose provider requires an API key, require non-empty key for auto-save
  if (f.id === null) {
    const preset = MODEL_PROVIDER_PRESETS.find((p) => p.id === f.providerPreset);
    if ((preset?.requiresApiKey ?? true) && !f.apiKey.trim()) {
      return false;
    }
  }
  return true;
}

export function ModelConfigModal({
  open,
  onClose,
  models,
  onModelsChanged,
}: ModelConfigModalProps) {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [initialSnapshot, setInitialSnapshot] = useState<string>(
    JSON.stringify(EMPTY_FORM)
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    availableModels?: string[];
  } | null>(null);

  const isDirty = JSON.stringify(form) !== initialSnapshot;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTestResult(null);
    if (models.length > 0) {
      selectModelForEdit(models[0]);
    } else {
      const fresh = { ...EMPTY_FORM, isDefault: true };
      setForm(fresh);
      setInitialSnapshot(JSON.stringify(fresh));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void handleRequestClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, form, initialSnapshot, saving]);

  if (!open) return null;

  function selectModelForEdit(m: PublicModelConfig) {
    setError(null);
    setTestResult(null);
    const next: FormState = {
      id: m.id,
      name: m.name,
      providerPreset: m.providerPreset || "custom",
      baseUrl: m.baseUrl,
      apiKey: "",
      model: m.model,
      temperature: m.temperature,
      maxTokens: m.maxTokens,
      maxSteps: m.maxSteps ?? 50,
      systemPrompt: m.systemPrompt,
      isDefault: m.isDefault,
    };
    setForm(next);
    setInitialSnapshot(JSON.stringify(next));
  }

  function startNewModel() {
    setError(null);
    setTestResult(null);
    const next: FormState = {
      ...EMPTY_FORM,
      id: null,
      name: "New OpenAI Endpoint",
      isDefault: models.length === 0,
    };
    setForm(next);
    setInitialSnapshot(JSON.stringify(next));
  }

  function applyPreset(presetId: string) {
    const preset = MODEL_PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setTestResult(null);
    setForm((prev) => {
      const switchingToCustom =
        preset.id === "custom" && prev.providerPreset !== "custom";
      return {
        ...prev,
        providerPreset: preset.id,
        name:
          prev.id === null
            ? `${preset.label}${preset.defaultModel ? ` (${preset.defaultModel})` : ""}`
            : prev.name,
        baseUrl:
          preset.id === "custom"
            ? switchingToCustom
              ? ""
              : prev.baseUrl
            : preset.baseUrl,
        model:
          preset.id === "custom"
            ? switchingToCustom
              ? ""
              : prev.model
            : preset.defaultModel,
      };
    });
  }

  async function handleTest() {
    setError(null);
    setTestResult(null);
    setTesting(true);
    try {
      const res = await fetch("/api/models/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: form.id || undefined,
          baseUrl: form.baseUrl,
          apiKey: form.apiKey || undefined,
          model: form.model,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setTestResult({
          ok: true,
          message: `连通成功 (${data.latencyMs}ms) · 模型响应: "${data.reply}"`,
          availableModels: data.availableModels || [],
        });
      } else {
        setTestResult({
          ok: false,
          message: data.error || "连接失败",
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : "测试请求失败",
      });
    } finally {
      setTesting(false);
    }
  }

  async function persistCurrentForm(silent = false): Promise<boolean> {
    if (!silent) {
      setError(null);
    }
    setSaving(true);
    try {
      const isEdit = Boolean(form.id);
      const url = isEdit ? `/api/models/${form.id}` : "/api/models";
      const method = isEdit ? "PATCH" : "POST";
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        providerPreset: form.providerPreset,
        baseUrl: form.baseUrl.trim(),
        model: form.model.trim(),
        temperature: Number(form.temperature),
        maxTokens: Number(form.maxTokens),
        maxSteps: Number(form.maxSteps),
        systemPrompt: form.systemPrompt,
        isDefault: form.isDefault,
      };
      if (form.apiKey.trim() || !isEdit) {
        payload.apiKey = form.apiKey.trim() || "ollama";
      }

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (!silent) {
          setError(data.error || "保存失败");
        }
        return false;
      }
      await onModelsChanged();
      if (!silent && data.model) {
        selectModelForEdit(data.model);
        setTestResult({ ok: true, message: "配置已保存" });
      }
      return true;
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : "保存请求失败");
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await persistCurrentForm(false);
  }

  async function handleRequestClose() {
    if (saving) return;
    if (isDirty && isFormValidForSave(form)) {
      await persistCurrentForm(true);
    }
    onClose();
  }

  async function handleSwitchModel(m: PublicModelConfig) {
    if (saving || m.id === form.id) return;
    if (form.id !== null && isDirty && isFormValidForSave(form)) {
      await persistCurrentForm(true);
    }
    selectModelForEdit(m);
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/models/${id}`, { method: "DELETE" });
    if (res.ok) {
      await onModelsChanged();
      if (form.id === id) {
        startNewModel();
      }
    }
  }

  const activePreset = MODEL_PROVIDER_PRESETS.find(
    (p) => p.id === form.providerPreset
  );
  const editingModel = models.find((m) => m.id === form.id);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          void handleRequestClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="flex h-[640px] w-full max-w-4xl overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl">
        {/* Left List */}
        <div className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-inset)]">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3.5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-indigo-400" />
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                模型服务配置
              </span>
            </div>
            <button
              type="button"
              onClick={startNewModel}
              className="flex items-center gap-1 rounded-md bg-indigo-600/20 px-2 py-1 text-xs font-medium text-indigo-600 dark:text-indigo-300 hover:bg-indigo-600/30 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              新增
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {models.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-subtle)] p-4 text-center text-xs text-slate-500">
                暂无模型配置
                <br />
                在右侧配置一个 OpenAI 兼容服务
              </div>
            ) : (
              models.map((m) => (
                <div
                  key={m.id}
                  onClick={() => void handleSwitchModel(m)}
                  className={cn(
                    "group flex cursor-pointer items-start justify-between rounded-lg border px-3 py-2.5 transition-all",
                    form.id === m.id
                      ? "border-indigo-500/50 bg-indigo-500/10"
                      : "border-transparent hover:bg-[var(--bg-hover)]"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                        {m.name}
                      </span>
                      {m.isDefault && (
                        <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {m.model}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-slate-500">
                      {m.baseUrl}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(m.id);
                    }}
                    className="ml-1 rounded p-1 text-slate-500 opacity-0 hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100 transition-all"
                    title="删除配置"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Form */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {form.id ? "编辑 OpenAI 兼容模型" : "新建 OpenAI 兼容模型"}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                支持 OpenAI / DeepSeek / OpenRouter / Ollama / vLLM / OneAPI 等任意兼容接口
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRequestClose()}
              className="rounded-lg p-1.5 text-slate-600 dark:text-slate-400 hover:bg-[var(--bg-hover)] hover:text-slate-900 dark:hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form
            onSubmit={handleSave}
            className="flex-1 overflow-y-auto p-5 space-y-4"
          >
            {/* Presets */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                快捷服务商预设
              </label>
              <div className="flex flex-wrap gap-1.5">
                {MODEL_PROVIDER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs transition-colors",
                      form.providerPreset === preset.id
                        ? "border-indigo-500 bg-indigo-500/20 text-indigo-700 dark:text-indigo-200"
                        : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-slate-700 dark:text-slate-300 hover:border-slate-500"
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {activePreset?.note && (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {activePreset.note}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  配置名称
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="例如：DeepSeek-V3 生产"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  模型 ID (Model)
                </label>
                <input
                  type="text"
                  required
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  placeholder="gpt-4.1 / deepseek-chat / qwen2.5-coder"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {activePreset && activePreset.suggestedModels.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">常用模型：</span>
                {activePreset.suggestedModels.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setForm({ ...form, model: m })}
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:text-slate-300 hover:border-indigo-500/60 hover:text-indigo-200"
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                API Base URL
              </label>
              <input
                type="url"
                required
                value={form.baseUrl}
                onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                placeholder="https://api.openai.com/v1"
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                <span>API Key</span>
                {editingModel?.hasApiKey && (
                  <span className="font-mono text-[11px] text-slate-500">
                    当前已保存: {editingModel.maskedApiKey}（留空保持不变）
                  </span>
                )}
              </label>
              <input
                type="password"
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                placeholder={
                  editingModel?.hasApiKey
                    ? "留空则保留原 API Key"
                    : "sk-...（本地 Ollama 可留空或填 ollama）"
                }
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Temperature</span>
                  <span className="font-mono text-indigo-600 dark:text-indigo-300">
                    {form.temperature}
                  </span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={form.temperature}
                  onChange={(e) =>
                    setForm({ ...form, temperature: Number(e.target.value) })
                  }
                  className="mt-2 w-full accent-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Max Tokens</span>
                  <span className="text-[10px] font-normal text-slate-500">
                    {form.maxTokens === 0 ? "自动" : "上限"}
                  </span>
                </label>
                <input
                  type="number"
                  min={0}
                  max={128000}
                  step={1024}
                  value={form.maxTokens === 0 ? "" : form.maxTokens}
                  placeholder="留空不限制"
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    setForm({
                      ...form,
                      maxTokens: raw === "" ? 0 : Math.max(0, Number(raw) || 0),
                    });
                  }}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500 outline-none focus:border-indigo-500"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {[
                    { label: "自动", val: 0 },
                    { label: "8K", val: 8192 },
                    { label: "16K", val: 16384 },
                    { label: "32K", val: 32768 },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setForm({ ...form, maxTokens: opt.val })}
                      className={cn(
                        "rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors",
                        form.maxTokens === opt.val
                          ? "border-indigo-500/60 bg-indigo-500/20 text-indigo-700 dark:text-indigo-200"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>最大工具步数</span>
                  <span className="text-[10px] font-normal text-slate-500">
                    1 ~ 100
                  </span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={form.maxSteps}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    setForm({
                      ...form,
                      maxSteps: Number.isFinite(parsed)
                        ? Math.min(100, Math.max(1, Math.floor(parsed)))
                        : 50,
                    });
                  }}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {[12, 25, 50, 100].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setForm({ ...form, maxSteps: val })}
                      className={cn(
                        "rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors",
                        form.maxSteps === val
                          ? "border-indigo-500/60 bg-indigo-500/20 text-indigo-700 dark:text-indigo-200"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                      )}
                    >
                      {val}步
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                追加系统提示词（可选）
              </label>
              <textarea
                rows={2}
                value={form.systemPrompt}
                onChange={(e) =>
                  setForm({ ...form, systemPrompt: e.target.value })
                }
                placeholder="例如：优先使用 TypeScript 严格模式，代码注释保持简洁中文..."
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) =>
                  setForm({ ...form, isDefault: e.target.checked })
                }
                className="rounded border-slate-600 bg-[var(--bg-surface)] accent-indigo-500"
              />
              设为新建会话的默认模型
            </label>

            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                <XCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {testResult && (
              <div
                className={cn(
                  "rounded-lg border px-3 py-2 text-xs",
                  testResult.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                )}
              >
                <div className="flex items-center gap-2">
                  {testResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span className="break-all">{testResult.message}</span>
                </div>
                {testResult.availableModels &&
                  testResult.availableModels.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      <span className="text-[11px] text-emerald-700/80 dark:text-emerald-200/70">
                        检测到端点模型：
                      </span>
                      {testResult.availableModels.slice(0, 10).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setForm({ ...form, model: m })}
                          className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/25"
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
              <button
                type="button"
                disabled={testing || !form.baseUrl || !form.model}
                onClick={handleTest}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-[var(--bg-hover)] disabled:opacity-50 transition-colors"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Zap className="h-3.5 w-3.5 text-amber-400" />
                )}
                测试连通性
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleRequestClose()}
                  className="rounded-lg px-3.5 py-2 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 disabled:opacity-50"
                >
                  关闭
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50 transition-colors"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  保存配置
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
