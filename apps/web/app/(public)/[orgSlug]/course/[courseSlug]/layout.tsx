import type { Metadata } from "next"
import { courseMetadata } from "@/lib/public-metadata"

export async function generateMetadata({ params }: { params: Promise<{ orgSlug: string; courseSlug: string }> }): Promise<Metadata> {
  const { orgSlug, courseSlug } = await params
  return courseMetadata(orgSlug, courseSlug)
}

export default function CourseLayout({ children }: { children: React.ReactNode }) {
  return children
}
