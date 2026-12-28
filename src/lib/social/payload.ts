// What each platform is sent, decided without talking to it. Pure, so the
// publishers (platforms/*.ts) and the tests agree.

// A post's video, or its slides in order. Instagram's API takes JPEG only,
// so each slide is also drawn as a .jpg; the PNG stays as the download.
export function pickMedia(names: string[]): { video: string | null; images: string[] } {
  const video = names.includes("video.mp4") ? "video.mp4" : null
  const num = (n: string) => Number(n.match(/\d+/)?.[0] ?? 0)
  const jpg = names.filter((n) => /^slide-\d+\.jpg$/.test(n)).sort((a, b) => num(a) - num(b))
  const png = names.filter((n) => /^slide-\d+\.png$/.test(n)).sort((a, b) => num(a) - num(b))
  return { video, images: (jpg.length ? jpg : png).slice(0, 10) }
}

// YouTube: a title of 100 characters at most without angle brackets, and
// #Shorts so a vertical video is shown as a Short. aiMade: a real-looking AI
// scene, which YouTube asks to be declared (it shows "Altered or synthetic
// content").
export function youtubeMetadata(title: string, caption: string, privacy: string, aiMade = false) {
  const clean = (s: string) => s.replace(/[<>]/g, "")
  return {
    snippet: {
      title: clean(title).slice(0, 100),
      description: `${clean(caption).slice(0, 4900)}\n\n#Shorts`,
      // Science & Technology.
      categoryId: "28",
    },
    status: {
      privacyStatus: ["public", "unlisted", "private"].includes(privacy) ? privacy : "public",
      selfDeclaredMadeForKids: false,
      ...(aiMade ? { containsSyntheticMedia: true } : {}),
    },
  }
}

// TikTok shows an unaudited app's posts to their author only: public once the
// app has passed TikTok's audit and TIKTOK_AUDITED is set.
export function tiktokPrivacy(options: string[], audited: boolean): string {
  if (audited && options.includes("PUBLIC_TO_EVERYONE")) return "PUBLIC_TO_EVERYONE"
  return options.includes("SELF_ONLY") || !options.length ? "SELF_ONLY" : options[0]
}

// A photo post's title (90 characters) is the caption's first line.
export const tiktokPhotoTitle = (caption: string) => (caption.split("\n")[0] ?? "").slice(0, 90)

// What to do with a draft sent to TikTok. TikTok takes no caption with a video
// draft, and no AI label with any draft, so both are left to the person.
export function tiktokDraftNote(kind: "video" | "photos", aiMade: boolean): string {
  const caption = kind === "video" ? "paste in the caption from here, " : ""
  const label = aiMade ? 'turn on the "AI-generated content" label, ' : ""
  return `Not public yet. Open the TikTok app, tap the message from Findway in your inbox, ${caption}${label}then tap Post.`
}

// LinkedIn's posts are written in its "little text" format, where ( ) [ ] {
// } < > @ | ~ _ * # and \ are markup: each is escaped, and a hashtag is
// written as LinkedIn's hashtag template so it still links.
export function littleText(text: string): string {
  const escaped = text.replace(/[\\()[\]{}<>@|~_*#]/g, (c) => `\\${c}`)
  return escaped.replace(/\\#([\p{L}\p{N}]+)/gu, (_m, tag: string) => `{hashtag|\\#|${tag}}`)
}

export function linkedinPost(author: string, commentary: string, content: Record<string, unknown> | null) {
  return {
    author,
    commentary: littleText(commentary),
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    ...(content ? { content } : {}),
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  }
}

// The content block for a LinkedIn post: one image, several, or a video.
export function linkedinContent(kind: "image" | "video", ids: string[], title: string): Record<string, unknown> | null {
  if (!ids.length) return null
  if (kind === "video") return { media: { id: ids[0], title: title.slice(0, 200) } }
  if (ids.length === 1) return { media: { id: ids[0] } }
  return { multiImage: { images: ids.slice(0, 20).map((id) => ({ id })) } }
}

// The parts of a video LinkedIn asks for, each [firstByte, lastByte].
export const slices = (instructions: { firstByte: number; lastByte: number }[]) => instructions.map((i) => [i.firstByte, i.lastByte + 1] as const)

// A platform's refusal, with what to do about it where the cause is known.
export function explainError(platform: string, message: string): string {
  const meta = platform === "instagram" || platform === "facebook"
  if (meta && /\(#10\)|\(#200\)|requires .*permission|permission(s)? (error|denied)|instagram_content_publish|pages_manage_posts/i.test(message)) {
    return `${message} — Meta has not granted Findway permission to post here. In the Meta app, add the permission (Use cases, or Facebook Login for Business > Configurations), then press Reconnect in Settings and tick the Page and the Instagram account.`
  }
  if (meta && /\(#190\)|OAuthException|session has (expired|been invalidated)|access token/i.test(message)) {
    return `${message} — The connection has expired or was removed. Press Reconnect in Settings.`
  }
  if (platform === "tiktok" && /unaudited_client_can_only_post_to_private_accounts|integration guidelines|private account/i.test(message)) {
    return `${message} — TikTok lets an app it has not audited post only to a private account. In the TikTok app: Profile, Menu, Settings and privacy, Privacy, turn on Private account; then press Retry. Once TikTok has audited the app, turn it off and set TIKTOK_AUDITED=1.`
  }
  if (platform === "tiktok" && /scope_not_authorized/i.test(message)) {
    return `${message} — TikTok has not let Findway send drafts to this account yet. Press Reconnect for TikTok in Settings and allow everything it asks, then press Retry.`
  }
  if (platform === "tiktok" && /too_many_pending_share/i.test(message)) {
    return `${message} — Five drafts are already waiting in TikTok. Post or delete some from the TikTok app's inbox, then press Retry.`
  }
  if (platform === "tiktok" && /spam_risk|too many/i.test(message)) {
    return `${message} — TikTok limits how often an account can post: try again later.`
  }
  return message
}
