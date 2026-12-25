import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/lib/db";
import { appArtifacts, sessions } from "@/lib/db/schema";
import { toAppArtifactDTO } from "@/lib/db/mappers";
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
            "Generate and publish an interactive live web application (multi-file HTML/CSS/JS) into the session's visual Preview sandbox. The user can immediately interact with the live rendered web app, inspect all source files, toggle desktop/mobile viewports, fullscreen it, or download it as standalone HTML. Always make the app self-contained (zero external CDN scripts required), visually polished, responsive, and genuinely interactive.",
          parameters: {
            type: "object",
            properties: {
              title: {
                type: "string",
                description: "Short display name of the generated web app.",
              },
              description: {
                type: "string",
                description: "Concise 1-sentence summary of the app features or changes in this version.",
              },
              files: {
                type: "array",
                description:
                  "Application source files (must include 'index.html', and optionally 'styles.css', 'app.js', etc.).",
                items: {
                  type: "object",
                  properties: {
                    path: {
                      type: "string",
                      description: "Relative file path, e.g. 'index.html', 'styles.css', 'app.js'.",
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
      summarize: (args) => `发布可视化 Web 应用「${String(args.title || "Web App")}」`,
      execute: async (args, ctx) => {
        const title =
          typeof args.title === "string" && args.title.trim()
            ? args.title.trim().slice(0, 100)
            : "Untitled Web App";
        const description =
          typeof args.description === "string"
            ? args.description.trim().slice(0, 400)
            : "";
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
            content: "files 数组不能为空，至少需要包含一个 index.html 文件。",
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
        const row = {
          id: nanoid(12),
          sessionId: ctx.sessionId,
          version: nextVersion,
          title,
          description,
          filesJson: JSON.stringify(files),
          createdAt: now,
        };

        await db.insert(appArtifacts).values(row);
        await db
          .update(sessions)
          .set({ updatedAt: now })
          .where(eq(sessions.id, ctx.sessionId));

        const artifact = toAppArtifactDTO(row);

        return {
          content: JSON.stringify({
            ok: true,
            artifactId: artifact.id,
            version: artifact.version,
            title: artifact.title,
            files: artifact.files.map((f) => f.path),
            note: "可视化 Web 应用已发布至 Preview 预览沙箱，用户可直接交互、切换源码/全屏或导出独立 HTML。",
          }),
          artifactCreated: artifact,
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
            "Read the source files of the latest generated web app artifact in this session so you can iterate on or fix bugs in it before publishing a new version.",
          parameters: {
            type: "object",
            properties: {},
          },
        },
      },
      summarize: () => "读取当前会话最新生成的 Web 应用源码",
      execute: async (_args, ctx) => {
        const [latest] = await db
          .select()
          .from(appArtifacts)
          .where(eq(appArtifacts.sessionId, ctx.sessionId))
          .orderBy(desc(appArtifacts.version))
          .limit(1);

        if (!latest) {
          return {
            content: "当前会话尚未生成任何 Web 应用。",
            isError: true,
          };
        }

        const dto = toAppArtifactDTO(latest);
        return {
          content: JSON.stringify(
            {
              version: dto.version,
              title: dto.title,
              description: dto.description,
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
