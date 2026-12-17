import { getPreferenceValues, open } from "@raycast/api";
import { execFile } from "child_process";
import { writeFile } from "fs/promises";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { Preferences, SortOrder, SubscribedChannel, Video, VideoDetails, YouTubePlaylist } from "./types";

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
 * Checks if the user pasted a direct YouTube video link into the search bar.
 */
export function isYouTubeUrl(input: string): boolean {
  return /^(https?:\/\/)?(www\.|m\.)?(youtube\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\/)/i.test(input.trim());
}

/**
 * Checks if the user pasted a YouTube playlist URL (or a watch URL with a list= parameter).
 */
export function extractPlaylistIdFromUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!/^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(trimmed)) {
    return null;
  }
  const match = trimmed.match(/[?&]list=([a-zA-Z0-9_-]+)/);
  if (!match) return null;
  const listId = match[1];
  // YouTube Mix playlists (RD...) cannot be fetched standalone via /playlist?list=
  return listId.startsWith("RD") ? null : listId;
}

export function formatDuration(seconds?: unknown): string | undefined {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return undefined;
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function runYtDlpJson(
  args: string[],
  signal?: AbortSignal,
  maxBuffer = 1024 * 1024 * 20,
): Promise<Record<string, unknown>> {
  const prefs = getPreferenceValues<Preferences>();
  const ytdlp = prefs.ytdlpPath.trim();

  return new Promise((resolve, reject) => {
    execFile(
      ytdlp,
      args,
      {
        signal,
        maxBuffer,
        env: getExecEnv(prefs),
      },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        try {
          resolve(JSON.parse(stdout) as Record<string, unknown>);
        } catch (parseError) {
          reject(parseError);
        }
      },
    );
  });
}

function getBestThumbnail(entry: Record<string, unknown>, fallback = ""): string {
  const thumbs = entry.thumbnails as { url?: string }[] | undefined;
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    const last = thumbs[thumbs.length - 1]?.url;
    if (last) return last;
  }
  return fallback;
}

function normalizeDescription(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.replace(/\s+/g, " ").trim();
  return cleaned || undefined;
}

function extractPublishedAt(entry: Record<string, unknown>): string | undefined {
  if (typeof entry.timestamp === "number" && Number.isFinite(entry.timestamp) && entry.timestamp > 0) {
    return new Date(entry.timestamp * 1000).toISOString();
  }
  if (
    typeof entry.release_timestamp === "number" &&
    Number.isFinite(entry.release_timestamp) &&
    entry.release_timestamp > 0
  ) {
    return new Date(entry.release_timestamp * 1000).toISOString();
  }
  if (typeof entry.upload_date === "string" && /^\d{8}$/.test(entry.upload_date)) {
    const year = entry.upload_date.slice(0, 4);
    const month = entry.upload_date.slice(4, 6);
    const day = entry.upload_date.slice(6, 8);
    return `${year}-${month}-${day}T00:00:00Z`;
  }
  return undefined;
}

function mapRawEntryToVideo(entry: Record<string, unknown>, fallbackChannel?: string): Video | null {
  if (!entry || typeof entry.id === "object" || !entry.id) return null;

  const title = typeof entry.title === "string" ? entry.title : "Untitled Video";
  if (title === "[Private video]" || title === "[Deleted video]" || entry.availability === "private") {
    return null;
  }

  const id = String(entry.id);
  const rawChannelId = typeof entry.channel_id === "string" ? entry.channel_id : undefined;
  const viewCount =
    typeof entry.view_count === "number"
      ? entry.view_count
      : typeof entry.concurrent_view_count === "number"
        ? entry.concurrent_view_count
        : undefined;

  return {
    id,
    title,
    url: String(entry.url || `https://www.youtube.com/watch?v=${id}`),
    channel: String(entry.channel || entry.uploader || fallbackChannel || "Unknown Channel"),
    channelId: rawChannelId?.startsWith("UC") ? rawChannelId : undefined,
    channelUrl:
      typeof entry.channel_url === "string"
        ? entry.channel_url
        : typeof entry.uploader_url === "string"
          ? entry.uploader_url
          : undefined,
    thumbnail: getBestThumbnail(entry, `https://i.ytimg.com/vi/${id}/hqdefault.jpg`),
    description: normalizeDescription(entry.description),
    viewCount,
    durationString: typeof entry.duration_string === "string" ? entry.duration_string : formatDuration(entry.duration),
    publishedAt: extractPublishedAt(entry),
  };
}

function mapRawEntryToPlaylist(entry: Record<string, unknown>): YouTubePlaylist | null {
  if (!entry || typeof entry.id === "object" || !entry.id) return null;

  const id = String(entry.id);
  const url = typeof entry.url === "string" ? entry.url : "";
  // Keep only real YouTube playlists (exclude channels and unviewable RD* Mixes)
  if (!url.includes("playlist?list=") || id.startsWith("RD")) {
    return null;
  }

  const rawChannelId = typeof entry.channel_id === "string" ? entry.channel_id : undefined;
  return {
    id,
    title: String(entry.title || "Untitled Playlist"),
    url,
    channel: String(entry.channel || entry.uploader || "YouTube Playlist"),
    channelId: rawChannelId?.startsWith("UC") ? rawChannelId : undefined,
    channelUrl:
      typeof entry.channel_url === "string"
        ? entry.channel_url
        : typeof entry.uploader_url === "string"
          ? entry.uploader_url
          : undefined,
    thumbnail: getBestThumbnail(entry),
    videoCount: typeof entry.playlist_count === "number" ? entry.playlist_count : undefined,
  };
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

export interface SearchYouTubeOptions {
  start?: number;
  count?: number;
  includePlaylists?: boolean;
}

export interface SearchYouTubeResult {
  videos: Video[];
  playlists: YouTubePlaylist[];
  hasMore: boolean;
  nextStart: number;
}

function buildVideoSearchTarget(query: string, sortOrder: SortOrder, end: number): string {
  if (sortOrder === "date") {
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=CAISAhAB`;
  }
  if (sortOrder === "views") {
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=CAMSAhAB`;
  }
  return `ytsearch${end}:${query}`;
}

/**
 * Searches YouTube for videos and playlist recommendations via --flat-playlist with pagination support.
 */
export async function searchYouTube(
  query: string,
  sortOrder: SortOrder,
  signal: AbortSignal,
  options: SearchYouTubeOptions = {},
): Promise<SearchYouTubeResult> {
  const prefs = getPreferenceValues<Preferences>();
  const defaultCount = parseInt(prefs.resultCount || "15", 10);
  const start = Math.max(1, options.start ?? 1);
  const count = Math.max(1, options.count ?? defaultCount);
  const end = start + count - 1;
  const includePlaylists = options.includePlaylists ?? start === 1;

  const videoTask =
    sortOrder === "playlists"
      ? Promise.resolve<{ videos: Video[]; rawCount: number; hasNonNull: boolean }>({
          videos: [],
          rawCount: 0,
          hasNonNull: false,
        })
      : (async () => {
          const target = buildVideoSearchTarget(query, sortOrder, end);
          const args = [
            "--flat-playlist",
            "--dump-single-json",
            "--extractor-args",
            "youtubetab:approximate_date",
            "--playlist-items",
            `${start}:${end}`,
            target,
          ];

          const data = await runYtDlpJson(args, signal);
          const rawEntries = Array.isArray(data.entries) ? (data.entries as Record<string, unknown>[]) : [];
          const videos = dedupeById(
            rawEntries
              .filter((entry) => entry && entry.ie_key !== "YoutubeTab")
              .map((entry) => mapRawEntryToVideo(entry))
              .filter((v): v is Video => v !== null),
          );

          return {
            videos,
            rawCount: rawEntries.length,
            hasNonNull: rawEntries.some(Boolean),
          };
        })();

  const playlistTask =
    sortOrder === "playlists" || includePlaylists
      ? (async () => {
          const playlistStart = sortOrder === "playlists" ? start : 1;
          const playlistEnd = sortOrder === "playlists" ? end : Math.min(count, 8);
          const data = await runYtDlpJson(
            [
              "--flat-playlist",
              "--dump-single-json",
              "--playlist-items",
              `${playlistStart}:${playlistEnd}`,
              `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAw%3D%3D`,
            ],
            signal,
          );
          const rawEntries = Array.isArray(data.entries) ? (data.entries as Record<string, unknown>[]) : [];
          return {
            playlists: dedupeById(
              rawEntries
                .map((entry) => mapRawEntryToPlaylist(entry))
                .filter((pl): pl is YouTubePlaylist => pl !== null),
            ),
            rawCount: rawEntries.length,
            hasNonNull: rawEntries.some(Boolean),
          };
        })()
      : Promise.resolve<{ playlists: YouTubePlaylist[]; rawCount: number; hasNonNull: boolean }>({
          playlists: [],
          rawCount: 0,
          hasNonNull: false,
        });

  const [videoRes, playlistRes] = await Promise.allSettled([videoTask, playlistTask]);

  if (signal.aborted) {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  }

  if (videoRes.status === "rejected" && playlistRes.status === "rejected") {
    throw videoRes.reason;
  }

  const videoPayload =
    videoRes.status === "fulfilled" ? videoRes.value : { videos: [], rawCount: 0, hasNonNull: false };
  const playlistPayload =
    playlistRes.status === "fulfilled" ? playlistRes.value : { playlists: [], rawCount: 0, hasNonNull: false };

  const primaryRawCount = sortOrder === "playlists" ? playlistPayload.rawCount : videoPayload.rawCount;
  const primaryHasNonNull = sortOrder === "playlists" ? playlistPayload.hasNonNull : videoPayload.hasNonNull;

  return {
    videos: videoPayload.videos,
    playlists: playlistPayload.playlists,
    hasMore: primaryHasNonNull && primaryRawCount >= count,
    nextStart: start + primaryRawCount,
  };
}

/**
 * Fetches the videos inside a YouTube playlist via --flat-playlist --dump-single-json.
 */
export async function fetchPlaylistVideos(
  playlistUrl: string,
  signal?: AbortSignal,
): Promise<{ playlist: YouTubePlaylist; videos: Video[] }> {
  const data = await runYtDlpJson(
    [
      "--flat-playlist",
      "--dump-single-json",
      "--extractor-args",
      "youtubetab:approximate_date",
      "--playlist-end",
      "100",
      playlistUrl,
    ],
    signal,
  );

  const fallbackChannel =
    typeof data.channel === "string"
      ? data.channel
      : typeof data.uploader === "string"
        ? data.uploader
        : "YouTube Playlist";

  const rawEntries = Array.isArray(data.entries) ? (data.entries as Record<string, unknown>[]) : [];
  const videos = dedupeById(
    rawEntries.map((entry) => mapRawEntryToVideo(entry, fallbackChannel)).filter((v): v is Video => v !== null),
  );

  const id = typeof data.id === "string" ? data.id : extractPlaylistIdFromUrl(playlistUrl) || playlistUrl;
  const rawChannelId = typeof data.channel_id === "string" ? data.channel_id : undefined;

  const playlist: YouTubePlaylist = {
    id,
    title: typeof data.title === "string" ? data.title : "YouTube Playlist",
    url: typeof data.webpage_url === "string" ? data.webpage_url : playlistUrl,
    channel: fallbackChannel,
    channelId: rawChannelId?.startsWith("UC") ? rawChannelId : undefined,
    channelUrl:
      typeof data.channel_url === "string"
        ? data.channel_url
        : typeof data.uploader_url === "string"
          ? data.uploader_url
          : undefined,
    thumbnail: getBestThumbnail(data, videos[0]?.thumbnail || ""),
    videoCount: typeof data.playlist_count === "number" ? data.playlist_count : videos.length,
  };

  return { playlist, videos };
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
      },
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
export async function fetchSubscriptionsFeed(channels: SubscribedChannel[], signal: AbortSignal): Promise<Video[]> {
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
    }),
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
export async function fetchVideoDetails(url: string, signal: AbortSignal): Promise<VideoDetails> {
  const data = await runYtDlpJson(["--dump-json", "--skip-download", "--no-playlist", url], signal, 1024 * 1024 * 15);

  return {
    description:
      typeof data.description === "string" && data.description ? data.description : "No description available.",
    uploadDate: typeof data.upload_date === "string" ? data.upload_date : undefined,
    likeCount: typeof data.like_count === "number" ? data.like_count : undefined,
    viewCount: typeof data.view_count === "number" ? data.view_count : undefined,
    durationString: typeof data.duration_string === "string" ? data.duration_string : undefined,
    channelId: typeof data.channel_id === "string" ? data.channel_id : undefined,
    channelUrl:
      typeof data.channel_url === "string"
        ? data.channel_url
        : typeof data.uploader_url === "string"
          ? data.uploader_url
          : undefined,
  };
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
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return "";
  const rawDiffMs = Date.now() - parsed;
  if (rawDiffMs < -86_400_000) return "";
  const diffMs = Math.max(0, rawDiffMs);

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
