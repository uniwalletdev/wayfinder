# Your own music for social videos

With the FAL_KEY repository secret set, each video gets music made for it by
AI (ElevenLabs Music, through fal.ai: see `scripts/social/lib/ai-media.mjs`).
Without it, the videos use the tracks you put here (.mp3, .m4a, .wav or .aac),
one per post in turn, or go out silent when there are none. Nothing is
synthesised note by note any more.

Only add music whose licence allows use in social posts and adverts, for
example tracks from the YouTube Audio Library marked "no attribution
required". Never commercial songs: the platforms mute or remove those.

A track is looped or cut to the video's length and faded at the end.
