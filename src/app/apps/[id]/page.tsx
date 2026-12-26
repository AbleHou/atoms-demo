import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { ArrowLeft, Atom } from "lucide-react";
import { db } from "@/lib/db";
import { publishedApps } from "@/lib/db/schema";
import { toPublishedAppDTO } from "@/lib/db/mappers";
import { bundleAppFilesToHtml } from "@/lib/preview/bundle";
import { ThemeSwitcher } from "@/components/theme/ThemeSwitcher";

export const dynamic = "force-dynamic";

export default async function StandalonePublishedAppPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [row] = await db
    .select()
    .from(publishedApps)
    .where(eq(publishedApps.id, id))
    .limit(1);

  if (!row) {
    notFound();
  }

  const app = toPublishedAppDTO(row);
  const bundledHtml = bundleAppFilesToHtml(app.files, {
    includeErrorBridge: false,
    title: app.title,
  });

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-slate-900 dark:text-slate-100">
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:border-indigo-500/45 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回工作台
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {app.title}
            </span>
            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              v{app.version}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
          <ThemeSwitcher compact />
          <div className="flex items-center gap-2">
            <div className="flex h-5 w-5 items-center justify-center rounded-md bg-gradient-to-br from-indigo-500 to-cyan-400">
              <Atom className="h-3.5 w-3.5 text-white" />
            </div>
            <span className="hidden sm:inline text-[11.5px]">
              Built &amp; Published with <strong className="text-slate-800 dark:text-slate-200">My Atoms</strong>
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-hidden bg-white">
        <iframe
          title={app.title}
          srcDoc={bundledHtml}
          sandbox="allow-scripts allow-forms allow-modals allow-popups"
          className="h-full w-full border-0"
        />
      </main>
    </div>
  );
}
