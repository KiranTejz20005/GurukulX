import type { Metadata } from "next"
import { AcademyShell } from "@/components/learn/AcademyShell"
import { academyMetadata } from "@/lib/public-metadata"

type Params = Promise<{ orgSlug: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return academyMetadata((await params).orgSlug)
}

export default async function PublicAcademyLayout({ children, params }: { children: React.ReactNode; params: Params }) {
  return <AcademyShell orgSlug={(await params).orgSlug}>{children}</AcademyShell>
}
