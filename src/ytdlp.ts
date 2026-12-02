import { getPreferenceValues, open } from "@raycast/api";
import { execFile } from "child_process";
import { writeFile } from "fs/promises";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { Preferences, SortOrder, SubscribedChannel, Video, VideoDetails } from "./types";

/**
 * Injects the user's configured Node (e.g., mise) and yt-dlp directories into PATH.
 */
function getExecEnv(prefs: Preferences): NodeJS.ProcessEnv {
  const extraPaths = [
    prefs.nodePath ? dirname(prefs.nodePath.trim()) : "",
    prefs.ytdlpPath ? dirname(prefs.ytdlpPath.trim()) : "",
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ].filter(Boolean);

  return {
    ...process.env,
    PATH: `${extraPaths.join(":")}:${process.env.PATH || "/usr/bin:/bin"}`,
  };
}

/**
 * Checks if the user pasted a direct YouTube link into the search bar.
 */
export function isYouTubeUrl(input: string): boolean {
  return /^(https?:\/\/)?(www\.|m\.)?(youtube\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\/)/i.test(input.trim());
}

/**
 * Fast anonymous search via --flat-playlist --dump-single-json.
 */
export function searchVideos(query: string, sortOrder: SortOrder, signal: AbortSignal): Promise<Video[]> {
  const prefs = getPreferenceValues<Preferences>();
  const ytdlp = prefs.ytdlpPath.trim();
  const count = parseInt(prefs.resultCount || "15", 10);
  const prefix = sortOrder === "date" ? `ytsearchdate${count}` : `ytsearch${count}`;

  return new Promise((resolve, reject) => {
    execFile(
      ytdlp,
      ["--flat-playlist", "--dump-single-json", `${prefix}:${query}`],
      {
        signal,
        maxBuffer: 1024 * 1024 * 15,
        env: getExecEnv(prefs),
      },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          const data = JSON.parse(stdout);
          const rawEntries = Array.isArray(data.entries) ? data.entries : [];

          const videos: Video[] = rawEntries
            .filter((entry: Record<string, unknown>) => entry && typeof entry.id === "object" === false && entry.id)
            .map((entry: Record<string, unknown>) => {
              const id = String(entry.id);
              const thumbs = entry.thumbnails as { url: string }[] | undefined;
              const bestThumb =
                thumbs && thumbs.length > 0 ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

              const rawChannelId = typeof entry.channel_id === "string" ? entry.channel_id : undefined;

              return {
                id,
                title: String(entry.title || "Untitled Video"),
                url: String(entry.url || `https://www.youtube.com/watch?v=${id}`),
                channel: String(entry.channel || entry.uploader || "Unknown Channel"),
                channelId: rawChannelId?.startsWith("UC") ? rawChannelId : undefined,
                channelUrl:
                  typeof entry.channel_url === "string"
                    ? entry.channel_url
                    : typeof entry.uploader_url === "string"
                      ? entry.uploader_url
                      : undefined,
                thumbnail: bestThumb,
                viewCount: typeof entry.view_count === "number" ? entry.view_count : undefined,
                durationString: typeof entry.duration_string === "string" ? entry.duration_string : undefined,
              };
            });

          if (sortOrder === "views") {
            videos.sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0));
          }

          resolve(videos);
        } catch (parseError) {
          reject(parseError);
        }
      }
    );
  });
}

/**
 * Ensures we have a valid UC... channel ID for YouTube RSS feeds.
 * Returns immediately if already present; otherwise resolves from the channel/video page.
 */
export async function resolveChannelId(video: Video): Promise<string | null> {
  if (video.channelId && video.channelId.startsWith("UC")) {
    return video.channelId;
  }

  const targetUrl = video.channelUrl || video.url;
  try {
    const res = await fetch(targetUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
    });
    const html = await res.text();
    const match =
      html.match(/<meta\s+itemprop="identifier"\s+content="(UC[a-zA-Z0-9_-]{22})"/) ||
      html.match(/"channelId":"(UC[a-zA-Z0-9_-]{22})"/);
    if (match) return match[1];
  } catch {
    // Fall back to yt-dlp metadata lookup below
  }

  const prefs = getPreferenceValues<Preferences>();
  return new Promise((resolve) => {
    execFile(
      prefs.ytdlpPath.trim(),
      ["--print", "channel_id", "--skip-download", "--no-playlist", video.url],
      { env: getExecEnv(prefs) },
      (error, stdout) => {
        const id = stdout?.trim();
        resolve(!error && id?.startsWith("UC") ? id : null);
      }
    );
  });
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function parseChannelRssXml(xml: string, fallbackChannel: SubscribedChannel, limit: number): Video[] {
  const entryMatches = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  const videos: Video[] = [];

  for (const entry of entryMatches.slice(0, limit)) {
    const idMatch = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    if (!idMatch) continue;

    const id = idMatch[1].trim();
    const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
    const publishedMatch = entry.match(/<published>([^<]+)<\/published>/);
    const authorMatch = entry.match(/<author>\s*<name>([\s\S]*?)<\/name>/);
    const viewsMatch = entry.match(/<media:statistics\s+views="(\d+)"/);
    const thumbMatch = entry.match(/<media:thumbnail\s+url="([^"]+)"/);

    videos.push({
      id,
      title: titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : "Untitled Video",
      url: `https://www.youtube.com/watch?v=${id}`,
      channel: authorMatch ? decodeXmlEntities(authorMatch[1].trim()) : fallbackChannel.title,
      channelId: fallbackChannel.id,
      channelUrl: fallbackChannel.url || `https://www.youtube.com/channel/${fallbackChannel.id}`,
      thumbnail: thumbMatch ? thumbMatch[1] : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      viewCount: viewsMatch ? Number(viewsMatch[1]) : undefined,
      publishedAt: publishedMatch ? publishedMatch[1].trim() : undefined,
    });
  }

  return videos;
}

/**
 * Fetches the top latest videos across all subscribed channels via public Atom RSS feeds in parallel.
 */
export async function fetchSubscriptionsFeed(
  channels: SubscribedChannel[],
  signal: AbortSignal
): Promise<Video[]> {
  if (channels.length === 0) return [];

  const prefs = getPreferenceValues<Preferences>();
  const perChannel = parseInt(prefs.videosPerChannel || "3", 10);

  const results = await Promise.allSettled(
    channels.map(async (channel) => {
      const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channel.id)}`;
      const response = await fetch(feedUrl, { signal });
      if (!response.ok) return [];
      const xml = await response.text();
      return parseChannelRssXml(xml, channel, perChannel);
    })
  );

  const merged: Video[] = [];
  for (const res of results) {
    if (res.status === "fulfilled") {
      merged.push(...res.value);
    }
  }

  merged.sort((a, b) => {
    const timeA = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const timeB = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return timeB - timeA;
  });

  return merged;
}

/**
 * Fetches full metadata (description, exact upload date, likes) for the ⌘+Enter Detail Preview.
 */
export function fetchVideoDetails(url: string, signal: AbortSignal): Promise<VideoDetails> {
  const prefs = getPreferenceValues<Preferences>();
  const ytdlp = prefs.ytdlpPath.trim();

  return new Promise((resolve, reject) => {
    execFile(
      ytdlp,
      ["--dump-json", "--skip-download", "--no-playlist", url],
      {
        signal,
        maxBuffer: 1024 * 1024 * 15,
        env: getExecEnv(prefs),
      },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }

        try {
          const data = JSON.parse(stdout);
          resolve({
            description: data.description || "No description available.",
            uploadDate: data.upload_date,
            likeCount: typeof data.like_count === "number" ? data.like_count : undefined,
            viewCount: typeof data.view_count === "number" ? data.view_count : undefined,
            durationString: data.duration_string,
            channelId: typeof data.channel_id === "string" ? data.channel_id : undefined,
            channelUrl: data.channel_url || data.uploader_url,
          });
        } catch (parseError) {
          reject(parseError);
        }
      }
    );
  });
}

/**
 * Writes a temporary .m3u playlist and launches it in IINA so all videos queue in IINA's playlist drawer.
 */
export async function playPlaylistInIINA(videos: Video[], playlistName = "playlist"): Promise<void> {
  if (videos.length === 0) return;

  if (videos.length === 1) {
    await open(videos[0].url, "com.colliderli.iina");
    return;
  }

  const safeSlug = playlistName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "playlist";
  const m3uPath = join(tmpdir(), `youtube-iina-${safeSlug}-${Date.now()}.m3u`);

  const lines = ["#EXTM3U"];
  for (const video of videos) {
    const cleanTitle = `${video.channel} - ${video.title}`.replace(/[\r\n]+/g, " ");
    lines.push(`#EXTINF:-1,${cleanTitle}`);
    lines.push(video.url);
  }

  await writeFile(m3uPath, lines.join("\n"), "utf8");
  await open(m3uPath, "com.colliderli.iina");
}

export function formatCompactNumber(num?: number): string {
  if (num === undefined || num === null) return "";
  return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(num);
}

export function formatUploadDate(yyyymmdd?: string): string {
  if (!yyyymmdd || yyyymmdd.length !== 8) return "";
  const year = Number(yyyymmdd.slice(0, 4));
  const month = Number(yyyymmdd.slice(4, 6)) - 1;
  const day = Number(yyyymmdd.slice(6, 8));
  return new Date(year, month, day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatRelativeTime(isoDate?: string): string {
  if (!isoDate) return "";
  const diffMs = Date.now() - Date.parse(isoDate);
  if (Number.isNaN(diffMs) || diffMs < 0) return "";

  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}