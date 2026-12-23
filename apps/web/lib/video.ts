export type VideoSource = { kind: 'file'; src: string } | { kind: 'embed'; src: string; provider: string } | { kind: 'link'; src: string }

const YOUTUBE_ID = /^[\w-]{11}$/

/** Start offset from `t=90`, `t=90s` or `t=1m30s`. */
function startSeconds(raw: string | null): number {
  if (!raw) return 0
  if (/^\d+s?$/.test(raw)) return parseInt(raw, 10)
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw)
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0
}

/**
 * How a lesson's video address can be shown. Only YouTube and Vimeo are framed, on an address built here from the
 * video id, so an author cannot frame an arbitrary page. Returns null for anything that is not http(s).
 */
export function videoSource(url: string | null | undefined): VideoSource | null {
  let u: URL
  try {
    u = new URL((url ?? '').trim())
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '')
  const parts = u.pathname.split('/').filter(Boolean)

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id =
      host === 'youtu.be'
        ? parts[0]
        : parts[0] === 'watch'
          ? u.searchParams.get('v')
          : ['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '')
            ? parts[1]
            : null
    if (id && YOUTUBE_ID.test(id)) {
      const start = startSeconds(u.searchParams.get('t') ?? u.searchParams.get('start'))
      return { kind: 'embed', provider: 'YouTube', src: `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ''}` }
    }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const at = parts.findIndex((p) => /^\d+$/.test(p))
    if (at >= 0) {
      // unlisted videos carry a hash: vimeo.com/<id>/<hash> or ?h=<hash>
      const hash = u.searchParams.get('h') ?? parts[at + 1]
      const ok = hash && /^[0-9a-f]+$/i.test(hash)
      return { kind: 'embed', provider: 'Vimeo', src: `https://player.vimeo.com/video/${parts[at]}${ok ? `?h=${hash}` : ''}` }
    }
  }
  if (/\.(mp4|webm|ogv|m4v|mov)$/i.test(u.pathname)) return { kind: 'file', src: u.href }
  return { kind: 'link', src: u.href }
}
