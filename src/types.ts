export interface Preferences {
  ytdlpPath: string;
  nodePath?: string;
  resultCount: string;
  gridColumns: string;
  primaryAction: "iina" | "browser" | "details";
  showRecentVideos: boolean;
  chromeProfile?: string;
}

export type FilterMode = "relevance" | "date" | "views" | "subscriptions";

export interface Video {
  id: string;
  title: string;
  url: string;
  channel: string;
  thumbnail: string;
  viewCount?: number;
  durationString?: string;
  watchedAt?: number;
}

export interface VideoDetails {
  description?: string;
  uploadDate?: string;
  likeCount?: number;
  viewCount?: number;
  durationString?: string;
  channelUrl?: string;
}