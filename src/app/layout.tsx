import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { AccountBar } from "@/components/account-bar";
import { ResumeApp } from "@/components/resume-app";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Equal Parts", template: "%s · Equal Parts" },
  description:
    "A home bar for friends & family: tasting log, bar inventory and recipes — Difford's Guide's Top 100 Tiki & Tropical Cocktails, the IBA official cocktails, and our own.",
  // iPhone "Add to Home Screen": open as its own app window, not a Safari tab.
  appleWebApp: { capable: true, title: "Equal Parts", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">
        <Suspense fallback={null}>
          <ResumeApp />
        </Suspense>
        <AccountBar />
        {children}
      </body>
    </html>
  );
}
