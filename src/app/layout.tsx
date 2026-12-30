import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";
import { Toaster } from "sonner";
import { ApiDiagnostics } from "@/components/debug/api-diagnostics";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { ThemeProvider } from "@/components/theme-provider";
import { LogoLayer } from "@/components/brand/logo-layer";
import { EARLY } from "@/lib/broken-load";
import { SITE_URL, TAGLINE } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: `PlannrAI - ${TAGLINE}`,
  description: TAGLINE,
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "PlannrAI",
  },
  openGraph: {
    title: "PlannrAI",
    description: TAGLINE,
    type: "website",
  },
  // The picture is opengraph-image.png in this folder
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#0f1419",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

import { GlobalInputSanitizer } from "@/components/GlobalInputSanitizer";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: EARLY }} />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('plannrai-theme')||'system';var d=t==='system'?window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light':t;document.documentElement.classList.add(d);}catch(e){}})()`,
          }}
        />
      </head>
      <body
        className="font-sans antialiased tracking-tight"
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          storageKey="plannrai-theme"
        >
          <GlobalInputSanitizer />
          <LogoLayer />
          <ToastProvider>
            {children}
            <ApiDiagnostics />
            <Toaster
              position="top-center"
              theme="system"
              richColors
              closeButton
              visibleToasts={3}
              className="!top-[calc(env(safe-area-inset-top)+1rem)]"
              toastOptions={{
                classNames: {
                  toast: "!bg-[var(--glass-bg)] !border-[var(--glass-border)] !text-[var(--text-primary)] !shadow-lg backdrop-blur-xl",
                  success: "!bg-[var(--color-success)]/15 !border-[var(--color-success)]/30 !text-[var(--color-success)]",
                  error: "!bg-[var(--color-error)]/15 !border-[var(--color-error)]/30 !text-[var(--color-error)]",
                  warning: "!bg-[var(--color-warning)]/15 !border-[var(--color-warning)]/30 !text-[var(--color-warning)]",
                  info: "!bg-[var(--color-primary)]/15 !border-[var(--color-primary)]/30 !text-[var(--color-primary)]",
                  closeButton: "!bg-[var(--glass-bg)] !text-[var(--text-tertiary)] hover:!text-[var(--text-primary)]",
                },
              }}
            />
            <SpeedInsights />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
