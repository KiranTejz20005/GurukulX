import { describe, expect, it } from 'vitest'
import { videoSource } from './video'

const yt = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'

describe('videoSource', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x', yt],
    ['https://youtu.be/dQw4w9WgXcQ?t=1m30s', `${yt}?start=90`],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', yt],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ?start=5', `${yt}?start=5`],
    ['https://vimeo.com/123456789', 'https://player.vimeo.com/video/123456789'],
    ['https://vimeo.com/123456789/abcdef12', 'https://player.vimeo.com/video/123456789?h=abcdef12'],
    ['https://vimeo.com/channels/staffpicks/123456789', 'https://player.vimeo.com/video/123456789'],
  ])('embeds %s', (url, src) => expect(videoSource(url)).toMatchObject({ kind: 'embed', src }))

  it('plays direct files and links everything else', () => {
    expect(videoSource('https://cdn.example.com/a.MP4?sig=1')).toMatchObject({ kind: 'file' })
    expect(videoSource('https://example.com/watch')).toMatchObject({ kind: 'link' })
    expect(videoSource('https://youtube.com/watch?v=bad"id')).toMatchObject({ kind: 'link' })
    expect(videoSource('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toMatchObject({ kind: 'link' })
  })

  it.each(['javascript:alert(1)', 'data:text/html,x', 'not a url', '', null, undefined])('refuses %s', (u) =>
    expect(videoSource(u)).toBeNull(),
  )
})
