import type { Metadata } from "next";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "My Atoms — Web AI Agent Workbench",
  description:
    "OpenAI-compatible Web AI Agent Demo with session management, pure GitHub API remote workspace, virtual staging diff, live web app studio, and atomic PR creation.",
};

const THEME_INIT_SCRIPT = `(function(){try{var m=localStorage.getItem('my-atoms-theme')||'system';var d=m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;if(d){r.classList.add('dark');r.classList.remove('light');r.style.colorScheme='dark';}else{r.classList.remove('dark');r.classList.add('light');r.style.colorScheme='light';}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="h-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] antialiased selection:bg-indigo-500/30 selection:text-indigo-900 dark:selection:text-indigo-100">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
