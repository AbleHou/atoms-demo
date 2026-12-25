import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { sessions } from "@/lib/db/schema";
import type { AgentTool } from "./types";
import type { SessionPlanStep } from "@/lib/types";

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
  ];
}
