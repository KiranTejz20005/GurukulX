import { getWebOrigin } from "@/lib/config"

export function embedSnippet(id: string, origin = getWebOrigin()) {
  return `<iframe src="${origin}/embed/${id}" title="GurukulX courses" width="100%" height="520" style="border:0;border-radius:12px;" loading="lazy"></iframe>`
}
