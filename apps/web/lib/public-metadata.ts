import { cache } from "react"
import type { Metadata } from "next"
import type { PublicOrg } from "./api-types"
import { API_URL } from "./config"

/**
 * Titles, descriptions and preview images of the public academy pages, made on the server so that search engines
 * and link previews see them. The pages load their own data in the browser and work without any of this.
 */

interface PublicCourseInfo {
  title: string
  description?: string | null
  thumbnail?: string | null
  modules: Array<{ lessons: Array<{ id: string; title: string; isPreview: boolean }> }>
}

/** Where this server reaches the API. In Docker that is not the address browsers use. */
const apiUrl = () => (process.env.API_INTERNAL_URL || API_URL).replace(/\/+$/, "")

type Found<T> = { data: T } | { missing: boolean }

/** `missing` is true only when the API says so. A slow or failing API must neither hold up nor hide the page. */
const read = cache(async (path: string): Promise<Found<unknown>> => {
  try {
    const res = await fetch(`${apiUrl()}/public/workspaces/${path}`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(3000) })
    return res.ok ? { data: (await res.json()) as unknown } : { missing: res.status === 404 }
  } catch {
    return { missing: false }
  }
})

// Route parameters arrive percent-encoded or not, depending on the caller.
const segment = (v: string) => {
  try {
    return encodeURIComponent(decodeURIComponent(v))
  } catch {
    return encodeURIComponent(v)
  }
}
const readOrg = (org: string) => read(segment(org)) as Promise<Found<PublicOrg>>
const readCourse = (org: string, course: string) => read(`${segment(org)}/courses/${segment(course)}`) as Promise<Found<PublicCourseInfo>>

const HIDDEN: Metadata = { robots: { index: false } }
const webAddress = (v: string | null | undefined) => (v && /^https?:\/\//i.test(v) ? v : undefined)
const orgName = (o: PublicOrg) => o.branding?.displayName || o.name

function summary(text: string | null | undefined): string | undefined {
  const s = text?.replace(/\s+/g, " ").trim()
  if (!s) return undefined
  return s.length > 160 ? `${s.slice(0, 157).trimEnd()}...` : s
}

function page(title: string, siteName: string, description: string | undefined, image: string | undefined): Metadata {
  return {
    title,
    description,
    openGraph: { type: "website", title, description, siteName, images: image ? [image] : undefined },
    twitter: { card: image ? "summary_large_image" : "summary", title, description },
  }
}

export async function academyMetadata(orgSlug: string, section?: string): Promise<Metadata> {
  const org = await readOrg(orgSlug)
  if (!("data" in org)) return org.missing ? { title: "Academy not found", ...HIDDEN } : {}
  const name = orgName(org.data)
  const brand = org.data.branding ?? {}
  const icon = webAddress(brand.faviconUrl)
  return {
    ...page(section ? `${section} | ${name}` : name, name, summary(brand.tagline) ?? `Courses from ${name}.`, webAddress(brand.logoUrl)),
    ...(icon ? { icons: { icon } } : {}),
  }
}

export async function courseMetadata(orgSlug: string, courseSlug: string, lessonId?: string): Promise<Metadata> {
  const [org, course] = await Promise.all([readOrg(orgSlug), readCourse(orgSlug, courseSlug)])
  if (!("data" in course)) return course.missing ? { title: "Course not found", ...HIDDEN } : {}
  const { title, description, thumbnail, modules } = course.data
  const name = "data" in org ? orgName(org.data) : orgSlug
  const image = webAddress(thumbnail) ?? ("data" in org ? webAddress(org.data.branding?.logoUrl) : undefined)
  const about = summary(description) ?? `A course from ${name}.`
  if (!lessonId) return page(`${title} | ${name}`, name, about, image)
  const lesson = modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId)
  // Only a free preview shows its content to a visitor, so only that is worth finding.
  return { ...page(lesson ? `${lesson.title} | ${title}` : `${title} | ${name}`, name, about, image), ...(lesson?.isPreview ? {} : HIDDEN) }
}
