import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "My Atoms — Web AI Agent Workbench",
  description:
    "OpenAI-compatible Web AI Agent Demo with session management, pure GitHub API remote workspace, virtual staging diff, and atomic PR creation.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark">
      <body className="h-screen overflow-hidden bg-[#090b10] text-[#eef2f9] antialiased selection:bg-indigo-500/30 selection:text-indigo-100">
        {children}
      </body>
    </html>
  );
}
