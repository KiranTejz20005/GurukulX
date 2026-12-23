import type { Metadata } from "next"
import { courseMetadata } from "@/lib/public-metadata"

export async function generateMetadata({ params }: { params: Promise<{ orgSlug: string; courseSlug: string; lessonSlug: string }> }): Promise<Metadata> {
  const { orgSlug, courseSlug, lessonSlug } = await params
  return courseMetadata(orgSlug, courseSlug, lessonSlug)
}

export default function LessonLayout({ children }: { children: React.ReactNode }) {
  return children
}
