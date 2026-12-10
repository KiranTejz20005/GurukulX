import { ReticleDev } from './reticle-dev';
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AppProviders } from "@/providers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "GurukulX - Next Generation LMS Platform",
  description: "Next Generation Learning Management System",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className={inter.className} suppressHydrationWarning>
        <ReticleDev />
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
