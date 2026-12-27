import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/lib/db";
import { appArtifacts, sandboxInstances, sessions } from "@/lib/db/schema";
import { toAppArtifactDTO } from "@/lib/db/mappers";
import {
  deployFilesToTaskSandbox,
  execInTaskSandbox,
} from "@/lib/sandbox/manager";
import type { AgentTool } from "./types";
import type { AppArtifactFile, SessionPlanStep } from "@/lib/types";

const VALID_STATUSES = new Set(["pending", "in_progress", "done", "blocked"]);

export function buildCoreWorkspaceTools(): AgentTool[] {
  return [
    {
      name: "workspace_update_plan",
      riskLevel: "stage",
      schema: {
        type: "function",
        function: {
          name: "workspace_update_plan",
          description:
            "Create or update the session's live engineering task plan shown as a pinned checklist at the top of the workspace. Always send the full ordered list of steps (3-8 concise steps) and update statuses as you progress.",
          parameters: {
            type: "object",
            properties: {
              steps: {
                type: "array",
                description: "Full ordered list of plan steps.",
                items: {
                  type: "object",
                  properties: {
                    id: {
                      type: "string",
                      description: "Short stable step id, e.g. 'step-1'.",
                    },
                    title: {
                      type: "string",
                      description: "Concise imperative step title (in user's language).",
                    },
                    status: {
                      type: "string",
                      enum: ["pending", "in_progress", "done", "blocked"],
                    },
                    detail: {
                      type: "string",
                      description: "Optional brief note or outcome for this step.",
                    },
                  },
                  required: ["title", "status"],
                },
              },
            },
            required: ["steps"],
          },
        },
      },
      summarize: (args) => {
        const steps = Array.isArray(args.steps) ? args.steps : [];
        return `更新实时执行计划（${steps.length} 个步骤）`;
      },
      execute: async (args, ctx) => {
        const rawSteps = Array.isArray(args.steps) ? args.steps : [];
        if (rawSteps.length === 0) {
          return {
            content: "steps 数组不能为空，请提供至少一个任务步骤。",
            isError: true,
          };
        }

        const normalized: SessionPlanStep[] = rawSteps
          .slice(0, 12)
          .map((item, idx) => {
            const obj =
              item && typeof item === "object"
                ? (item as Record<string, unknown>)
                : {};
            const rawStatus =
              typeof obj.status === "string" && VALID_STATUSES.has(obj.status)
                ? (obj.status as SessionPlanStep["status"])
                : "pending";
            return {
              id:
                typeof obj.id === "string" && obj.id.trim()
                  ? obj.id.trim()
                  : `step-${idx + 1}`,
              title:
                typeof obj.title === "string" && obj.title.trim()
                  ? obj.title.trim().slice(0, 120)
                  : `步骤 ${idx + 1}`,
              status: rawStatus,
              detail:
                typeof obj.detail === "string" && obj.detail.trim()
                  ? obj.detail.trim().slice(0, 200)
                  : undefined,
            };
          });

        await db
          .update(sessions)
          .set({
            planJson: JSON.stringify(normalized),
            updatedAt: Date.now(),
          })
          .where(eq(sessions.id, ctx.sessionId));

        const doneCount = normalized.filter((s) => s.status === "done").length;
        return {
          content: JSON.stringify({
            ok: true,
            totalSteps: normalized.length,
            doneSteps: doneCount,
          }),
          planUpdated: normalized,
        };
      },
    },
    {
      name: "workspace_publish_app",
      riskLevel: "stage",
      schema: {
        type: "function",
        function: {
          name: "workspace_publish_app",
          description:
            "Write a multi-file web application (supports both full-stack Node.js HTTP server + frontend e.g. server.js + public/index.html, or static index.html + styles.css + app.js) into this task's isolated backend sandbox container, run syntax verification (node --check), start the HTTP server inside the isolated container, verify HTTP health, and publish a versioned snapshot for live proxied preview. IMPORTANT: Use relative paths (./api/..., ./styles.css, ./app.js) in frontend HTML/JS so all requests work cleanly through the sandbox reverse proxy. If writing server.js, listen on process.env.PORT || 4000 and host process.env.HOST || '0.0.0.0', and persist any runtime JSON data under ./data/ so data survives restarts and rollbacks.",
          parameters: {
            type: "object",
            properties: {
              title: {
                type: "string",
                description: "Short display name of the generated web app.",
              },
              description: {
                type: "string",
                description:
                  "Concise 1-sentence summary of the app features or changes in this version.",
              },
              entryCommand: {
                type: "string",
                description:
                  "Optional start command inside the isolated Node 22 sandbox (e.g. 'node server.js'). Omit for auto-detection (runs server.js if present, otherwise serves static files via built-in Node HTTP server).",
              },
              files: {
                type: "array",
                description:
                  "Application source files (e.g. 'server.js', 'public/index.html', 'public/styles.css', 'public/app.js' or 'index.html', 'styles.css', 'app.js').",
                items: {
                  type: "object",
                  properties: {
                    path: {
                      type: "string",
                      description: "Relative file path.",
                    },
                    content: {
                      type: "string",
                      description: "Complete file source code.",
                    },
                  },
                  required: ["path", "content"],
                },
              },
            },
            required: ["title", "files"],
          },
        },
      },
      summarize: (args) => `在后端隔离沙箱部署应用「${String(args.title || "Web App")}」`,
      execute: async (args, ctx) => {
        const title =
          typeof args.title === "string" && args.title.trim()
            ? args.title.trim().slice(0, 100)
            : "Untitled Web App";
        const description =
          typeof args.description === "string"
            ? args.description.trim().slice(0, 400)
            : "";
        const entryCommand =
          typeof args.entryCommand === "string" ? args.entryCommand.trim() : "";
        const rawFiles = Array.isArray(args.files) ? args.files : [];

        const files: AppArtifactFile[] = rawFiles
          .filter(
            (f): f is { path: string; content: string } =>
              Boolean(f) &&
              typeof f === "object" &&
              typeof (f as { path?: unknown }).path === "string" &&
              typeof (f as { content?: unknown }).content === "string"
          )
          .map((f) => ({
            path: f.path.trim().replace(/^\.?\//, ""),
            content: f.content,
          }))
          .filter((f) => f.path.length > 0);

        if (files.length === 0) {
          return {
            content: "files 数组不能为空，至少需要包含一个应用源码文件。",
            isError: true,
          };
        }

        const [latest] = await db
          .select({ version: appArtifacts.version })
          .from(appArtifacts)
          .where(eq(appArtifacts.sessionId, ctx.sessionId))
          .orderBy(desc(appArtifacts.version))
          .limit(1);

        const nextVersion = (latest?.version ?? 0) + 1;
        const now = Date.now();
        const artifactId = nanoid(12);
        const row = {
          id: artifactId,
          sessionId: ctx.sessionId,
          version: nextVersion,
          title,
          description,
          filesJson: JSON.stringify(files),
          runtimeType: "backend-sandbox",
          entryCommand,
          createdAt: now,
        };

        await db.insert(appArtifacts).values(row);
        await db
          .update(sessions)
          .set({ updatedAt: now })
          .where(eq(sessions.id, ctx.sessionId));

        const artifact = toAppArtifactDTO(row);

        // Execute real per-task backend sandbox write -> syntax check -> server boot -> HTTP healthcheck!
        const deployed = await deployFilesToTaskSandbox({
          sessionId: ctx.sessionId,
          files,
          entryCommand: entryCommand || undefined,
          artifactId: artifact.id,
          version: artifact.version,
          cleanExistingCode: true,
        });

        const hasFailure = !deployed.verification.ok || !deployed.health.ok;

        return {
          content: JSON.stringify(
            {
              ok: !hasFailure,
              artifactId: artifact.id,
              version: artifact.version,
              title: artifact.title,
              files: artifact.files.map((f) => f.path),
              sandbox: {
                runtimeMode: deployed.instance.runtimeMode,
                containerId: deployed.instance.containerId,
                containerName: deployed.instance.containerName,
                status: deployed.instance.status,
                entryCommand: deployed.instance.entryCommand,
                previewUrl: deployed.instance.previewUrl,
              },
              verification: deployed.verification,
              health: deployed.health,
              note: hasFailure
                ? "后端沙箱校验或启动存在异常，请根据 verification.stderr / health.error 修复后重新调用 workspace_publish_app。"
                : "代码已写入该任务的后端隔离沙箱并启动服务，通过 HTTP 健康检查，用户可在右侧 Preview 面板实时交互并查看完整后端运行日志。",
            },
            null,
            2
          ),
          isError: hasFailure,
          artifactCreated: artifact,
          sandboxUpdated: {
            instance: deployed.instance,
            latestRun: deployed.latestRun,
          },
        };
      },
    },
    {
      name: "sandbox_exec",
      riskLevel: "stage",
      schema: {
        type: "function",
        function: {
          name: "sandbox_exec",
          description:
            "Execute a shell or Node.js command inside this session's isolated per-task backend sandbox container (working dir: /workspace, no outbound internet, 256MB RAM / 0.5 CPU cap). Use this to run unit tests, curl/fetch-check local endpoints (via node -e), inspect ./data files, or debug startup issues. All runs are recorded in the verifiable backend audit log.",
          parameters: {
            type: "object",
            properties: {
              command: {
                type: "string",
                description:
                  "Shell command to run inside the isolated task sandbox, e.g. 'node --check server.js' or 'ls -la'.",
              },
            },
            required: ["command"],
          },
        },
      },
      summarize: (args) => `在后端隔离沙箱执行命令: ${String(args.command || "")}`,
      execute: async (args, ctx) => {
        const command =
          typeof args.command === "string" ? args.command.trim() : "";
        if (!command) {
          return { content: "command 不能为空。", isError: true };
        }
        const { run, instance } = await execInTaskSandbox(
          ctx.sessionId,
          command,
          20000
        );
        return {
          content: JSON.stringify(
            {
              ok: run.exitCode === 0,
              runtimeMode: run.runtimeMode,
              containerId: run.containerId,
              containerName: run.containerName,
              exitCode: run.exitCode,
              durationMs: run.durationMs,
              stdout: run.stdout,
              stderr: run.stderr,
            },
            null,
            2
          ),
          isError: run.exitCode !== 0,
          sandboxUpdated: { instance, latestRun: run },
        };
      },
    },
    {
      name: "workspace_read_latest_app",
      riskLevel: "read",
      schema: {
        type: "function",
        function: {
          name: "workspace_read_latest_app",
          description:
            "Read the source files of the currently active web app version in this session's sandbox (respecting any version rollback) so you can iterate on or fix bugs accurately before publishing a new version.",
          parameters: {
            type: "object",
            properties: {},
          },
        },
      },
      summarize: () => "读取当前沙箱激活版本的 Web 应用源码",
      execute: async (_args, ctx) => {
        // Respect activeArtifactId if the user rolled back to an earlier version!
        const [sbx] = await db
          .select()
          .from(sandboxInstances)
          .where(eq(sandboxInstances.sessionId, ctx.sessionId))
          .limit(1);

        let activeRow = null;
        if (sbx?.activeArtifactId) {
          const [found] = await db
            .select()
            .from(appArtifacts)
            .where(eq(appArtifacts.id, sbx.activeArtifactId))
            .limit(1);
          activeRow = found ?? null;
        }

        if (!activeRow) {
          const [latest] = await db
            .select()
            .from(appArtifacts)
            .where(eq(appArtifacts.sessionId, ctx.sessionId))
            .orderBy(desc(appArtifacts.version))
            .limit(1);
          activeRow = latest ?? null;
        }

        if (!activeRow) {
          return {
            content: "当前会话尚未生成任何 Web 应用。",
            isError: true,
          };
        }

        const dto = toAppArtifactDTO(activeRow);
        return {
          content: JSON.stringify(
            {
              version: dto.version,
              title: dto.title,
              description: dto.description,
              entryCommand: dto.entryCommand,
              files: dto.files,
            },
            null,
            2
          ),
        };
      },
    },
  ];
}
