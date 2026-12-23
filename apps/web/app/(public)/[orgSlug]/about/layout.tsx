import type { Metadata } from "next"
import { academyMetadata } from "@/lib/public-metadata"

export async function generateMetadata({ params }: { params: Promise<{ orgSlug: string }> }): Promise<Metadata> {
  const { orgSlug } = await params
  return academyMetadata(orgSlug, "About")
}

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children
}
