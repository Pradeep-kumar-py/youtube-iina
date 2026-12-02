import { getPreferenceValues } from "@raycast/api";
import { execFile } from "child_process";
import { dirname } from "path";
import { FilterMode, Preferences, Video, VideoDetails } from "./types";

/**
 * Injects the user's configured Node (e.g., mise) and yt-dlp directories into PATH.
 * Raycast does not load ~/.zshrc, so yt-dlp needs this to locate Node for JS challenges.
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
 * Normalizes raw --flat-playlist JSON entries into clean Video objects,
 * filtering out non-video items (such as channel links occasionally returned by :ytsubs).
 */
function parseVideoEntries(rawEntries: unknown): Video[] {
  if (!Array.isArray(rawEntries)) return [];

  return rawEntries
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && "id" in entry))
    .filter((entry) => {
      const id = String(entry.id || "");
      const url = String(entry.url || "");
      // Standard YouTube video IDs are 11 chars; filter out channel URLs/IDs
      return id.length === 11 && !url.includes("/@") && !url.includes("/channel/");
    })
    .map((entry) => {
      const id = String(entry.id);
      const thumbs = entry.thumbnails as { url: string }[] | undefined;
      const bestThumb =
        thumbs && thumbs.length > 0 ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

      return {
        id,
        title: String(entry.title || "Untitled Video"),
        url: String(entry.url || `https://www.youtube.com/watch?v=${id}`),
        channel: String(entry.channel || entry.uploader || "Unknown Channel"),
        thumbnail: bestThumb,
        viewCount: typeof entry.view_count === "number" ? entry.view_count : undefined,
        durationString: typeof entry.duration_string === "string" ? entry.duration_string : undefined,
      };
    });
}

/**
 * Fast anonymous search via --flat-playlist --dump-single-json (~1-2 seconds).
 */
export function searchVideos(query: string, mode: Exclude<FilterMode, "subscriptions">, signal: AbortSignal): Promise<Video[]> {
  const prefs = getPreferenceValues<Preferences>();
  const ytdlp = prefs.ytdlpPath.trim();
  const count = parseInt(prefs.resultCount || "15", 10);
  const prefix = mode === "date" ? `ytsearchdate${count}` : `ytsearch${count}`;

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
          const videos = parseVideoEntries(data.entries);

          if (mode === "views") {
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
 * Fetches the user's YouTube Subscriptions feed using Chrome cookies (:ytsubs).
 */
export function fetchSubscriptions(signal: AbortSignal): Promise<Video[]> {
  const prefs = getPreferenceValues<Preferences>();
  const ytdlp = prefs.ytdlpPath.trim();
  const count = parseInt(prefs.resultCount || "15", 10);
  const profile = prefs.chromeProfile?.trim();
  const cookieTarget = profile ? `chrome:${profile}` : "chrome";

  return new Promise((resolve, reject) => {
    execFile(
      ytdlp,
      [
        "--cookies-from-browser",
        cookieTarget,
        "--flat-playlist",
        "--playlist-end",
        String(count),
        "--dump-single-json",
        ":ytsubs",
      ],
      {
        signal,
        maxBuffer: 1024 * 1024 * 15,
        env: getExecEnv(prefs),
      },
      (error, stdout, stderr) => {
        if (error) {
          if (stderr?.includes("Operation not permitted") || stderr?.includes("Keychain")) {
            reject(new Error("Chrome cookie access blocked. Click 'Always Allow' on the macOS Keychain prompt and retry."));
            return;
          }
          reject(error);
          return;
        }

        try {
          const data = JSON.parse(stdout);
          resolve(parseVideoEntries(data.entries));
        } catch (parseError) {
          reject(parseError);
        }
      }
    );
  });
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
 * Formats large numbers into compact strings (e.g., 117000000 -> "117M").
 */
export function formatCompactNumber(num?: number): string {
  if (num === undefined || num === null) return "";
  return Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(num);
}

/**
 * Converts yt-dlp's YYYYMMDD string into a readable date (e.g., "20261115" -> "Nov 15, 2026").
 */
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