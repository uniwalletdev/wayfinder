import type { PlatformResult } from "../autopost"

// What a publisher is given for one post: the words for its platform, a
// title, and the media, each with a public signed link (for platforms that
// fetch it) and its bytes (for platforms it is uploaded to).
export interface MediaFile {
  name: string
  url: string
  contentType: string
  size: number
  bytes: () => Promise<Buffer>
}

export interface PublishInput {
  postId: string
  caption: string
  title: string
  media: MediaFile[]
  // Its video has a real-looking scene made by AI (the "ai-made" check):
  // TikTok and YouTube are told, as their rules ask.
  aiMade?: boolean
}

export type Publish = (input: PublishInput) => Promise<PlatformResult>

export const now = () => new Date().toISOString()
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
