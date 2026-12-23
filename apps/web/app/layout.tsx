import { ReticleDev } from './reticle-dev';
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AppProviders } from "@/providers";
import { THEME_SCRIPT } from "@/components/layout/theme-script";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "GurukulX - Next Generation LMS Platform",
  description: "Next Generation Learning Management System",
  // Not app/favicon.ico: Next.js would add that to every page, even where an academy sets its own icon.
  icons: { icon: "/favicon.ico" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className={inter.className} suppressHydrationWarning>
        <ReticleDev />
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
