export interface Preferences {
  ytdlpPath: string;
  nodePath?: string;
  resultCount: string;
  videosPerChannel: string;
  searchLayout?: "list" | "grid";
  gridColumns: string;
  primaryAction: "iina" | "browser" | "details";
  showRecentVideos: boolean;
}

export type SortOrder = "relevance" | "date" | "views" | "playlists";

export interface Video {
  id: string;
  title: string;
  url: string;
  channel: string;
  channelId?: string;
  channelUrl?: string;
  thumbnail: string;
  description?: string;
  viewCount?: number;
  durationString?: string;
  publishedAt?: string;
  watchedAt?: number;
}

export interface YouTubePlaylist {
  id: string;
  title: string;
  url: string;
  channel: string;
  channelId?: string;
  channelUrl?: string;
  thumbnail: string;
  videoCount?: number;
}

export interface VideoDetails {
  description?: string;
  uploadDate?: string;
  likeCount?: number;
  viewCount?: number;
  durationString?: string;
  channelId?: string;
  channelUrl?: string;
}

export interface SubscribedChannel {
  id: string;
  title: string;
  url?: string;
  subscribedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  videos: Video[];
  createdAt: number;
  updatedAt: number;
  sourcePlaylistId?: string;
  sourcePlaylistUrl?: string;
}
