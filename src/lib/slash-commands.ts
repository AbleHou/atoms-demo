export interface SlashCommandDef {
  name: string;
  usage: string;
  description: string;
  category: "session" | "workspace" | "agent";
  acceptsArgs?: boolean;
}

export const SLASH_COMMANDS: SlashCommandDef[] = [
  {
    name: "clear",
    usage: "/clear",
    description: "清空当前会话的对话历史（保留仓库绑定与暂存改动）",
    category: "session",
  },
  {
    name: "compact",
    usage: "/compact",
    description: "压缩早期上下文为高密度摘要，释放 Token 预算",
    category: "session",
  },
  {
    name: "new",
    usage: "/new [标题]",
    description: "快速新建一个会话，可选附带会话标题",
    category: "session",
    acceptsArgs: true,
  },
  {
    name: "mode",
    usage: "/mode [ask|agent]",
    description: "切换会话模式（Ask 只读分析 / Agent 协作）",
    category: "session",
    acceptsArgs: true,
  },
  {
    name: "repo",
    usage: "/repo",
    description: "绑定或切换当前会话的 GitHub 远程仓库",
    category: "workspace",
  },
  {
    name: "model",
    usage: "/model",
    description: "打开模型服务配置弹窗",
    category: "workspace",
  },
  {
    name: "files",
    usage: "/files",
    description: "打开右侧远程仓库文件浏览器",
    category: "workspace",
  },
  {
    name: "changes",
    usage: "/changes",
    description: "打开右侧虚拟暂存区 Diff 面板",
    category: "workspace",
  },
  {
    name: "issues",
    usage: "/issues",
    description: "打开右侧 GitHub Issues / PRs 面板",
    category: "workspace",
  },
  {
    name: "trace",
    usage: "/trace",
    description: "打开右侧 Agent 执行瀑布图与 Token 可观测性面板",
    category: "workspace",
  },
  {
    name: "preview",
    usage: "/preview",
    description: "打开右侧可视化 Web 应用预览沙箱",
    category: "workspace",
  },
  {
    name: "apps",
    usage: "/apps",
    description: "打开「应用展示」广场，体验所有已发布的可视化应用",
    category: "workspace",
  },
  {
    name: "review",
    usage: "/review [PR编号]",
    description: "让 Agent 审查指定 PR（或当前暂存的 Diff 改动）",
    category: "agent",
    acceptsArgs: true,
  },
  {
    name: "demo",
    usage: "/demo",
    description: "一键启动内置 Demo 沙箱（免配 Key 体验完整 Diff 与 PR 审批流）",
    category: "workspace",
  },
  {
    name: "help",
    usage: "/help",
    description: "查看全部可用的斜杠指令说明",
    category: "session",
  },
];

export interface ParsedSlashCommand {
  name: string;
  args: string;
}

export function parseSlashCommand(input: string): ParsedSlashCommand | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith("/")) return null;
  const match = /^\/([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!match) return null;
  return {
    name: match[1].toLowerCase(),
    args: (match[2] || "").trim(),
  };
}

export function filterSlashCommands(input: string): SlashCommandDef[] {
  if (!input.startsWith("/") || input.includes("\n")) return [];
  // Only show popup while typing the command token (before first space)
  if (input.includes(" ")) return [];
  const query = input.slice(1).toLowerCase();
  if (!query) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (cmd) =>
      cmd.name.startsWith(query) ||
      cmd.name.includes(query) ||
      cmd.description.toLowerCase().includes(query)
  );
}
