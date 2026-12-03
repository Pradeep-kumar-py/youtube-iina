import { LocalStorage } from "@raycast/api";
import { Playlist, SubscribedChannel, Video } from "./types";

const KEYS = {
  RECENT_VIDEOS: "recent-videos",
  SUBSCRIPTIONS: "subscribed-channels",
  LIKED_VIDEOS: "liked-videos",
  PLAYLISTS: "custom-playlists",
} as const;

const MAX_RECENT_VIDEOS = 15;

async function readArray<T>(key: string): Promise<T[]> {
  const raw = await LocalStorage.getItem<string>(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

async function writeArray<T>(key: string, items: T[]): Promise<void> {
  await LocalStorage.setItem(key, JSON.stringify(items));
}

// ==========================================
// 1. Recent Videos
// ==========================================

export async function getRecentVideos(): Promise<Video[]> {
  return readArray<Video>(KEYS.RECENT_VIDEOS);
}

export async function addRecentVideo(video: Video): Promise<Video[]> {
  const current = await getRecentVideos();
  const updated = [{ ...video, watchedAt: Date.now() }, ...current.filter((v) => v.id !== video.id)].slice(
    0,
    MAX_RECENT_VIDEOS,
  );
  await writeArray(KEYS.RECENT_VIDEOS, updated);
  return updated;
}

export async function removeRecentVideo(videoId: string): Promise<Video[]> {
  const current = await getRecentVideos();
  const updated = current.filter((v) => v.id !== videoId);
  await writeArray(KEYS.RECENT_VIDEOS, updated);
  return updated;
}

export async function clearRecentVideos(): Promise<void> {
  await LocalStorage.removeItem(KEYS.RECENT_VIDEOS);
}

// ==========================================
// 2. Subscribed Channels (RSS)
// ==========================================

export async function getSubscribedChannels(): Promise<SubscribedChannel[]> {
  return readArray<SubscribedChannel>(KEYS.SUBSCRIPTIONS);
}

export async function subscribeChannel(
  channel: Omit<SubscribedChannel, "subscribedAt">,
): Promise<{ added: boolean; channels: SubscribedChannel[] }> {
  const current = await getSubscribedChannels();
  if (current.some((c) => c.id === channel.id)) {
    return { added: false, channels: current };
  }

  const updated: SubscribedChannel[] = [{ ...channel, subscribedAt: Date.now() }, ...current];
  await writeArray(KEYS.SUBSCRIPTIONS, updated);
  return { added: true, channels: updated };
}

export async function unsubscribeChannel(channelId: string): Promise<SubscribedChannel[]> {
  const current = await getSubscribedChannels();
  const updated = current.filter((c) => c.id !== channelId);
  await writeArray(KEYS.SUBSCRIPTIONS, updated);
  return updated;
}

export async function importSubscribedChannels(
  incoming: Omit<SubscribedChannel, "subscribedAt">[],
): Promise<{ addedCount: number; channels: SubscribedChannel[] }> {
  const current = await getSubscribedChannels();
  const existingIds = new Set(current.map((c) => c.id));
  const now = Date.now();

  const newChannels: SubscribedChannel[] = [];
  for (const ch of incoming) {
    if (!ch.id || existingIds.has(ch.id)) continue;
    existingIds.add(ch.id);
    newChannels.push({ ...ch, subscribedAt: now });
  }

  const updated = [...newChannels, ...current];
  await writeArray(KEYS.SUBSCRIPTIONS, updated);
  return { addedCount: newChannels.length, channels: updated };
}

// ==========================================
// 3. Liked Videos
// ==========================================

export async function getLikedVideos(): Promise<Video[]> {
  return readArray<Video>(KEYS.LIKED_VIDEOS);
}

export async function toggleLikedVideo(video: Video): Promise<{ liked: boolean; videos: Video[] }> {
  const current = await getLikedVideos();
  const exists = current.some((v) => v.id === video.id);

  if (exists) {
    const updated = current.filter((v) => v.id !== video.id);
    await writeArray(KEYS.LIKED_VIDEOS, updated);
    return { liked: false, videos: updated };
  }

  const updated = [video, ...current];
  await writeArray(KEYS.LIKED_VIDEOS, updated);
  return { liked: true, videos: updated };
}

export async function removeLikedVideo(videoId: string): Promise<Video[]> {
  const current = await getLikedVideos();
  const updated = current.filter((v) => v.id !== videoId);
  await writeArray(KEYS.LIKED_VIDEOS, updated);
  return updated;
}

// ==========================================
// 4. Custom Playlists (Folders)
// ==========================================

export async function getPlaylists(): Promise<Playlist[]> {
  return readArray<Playlist>(KEYS.PLAYLISTS);
}

export async function createPlaylist(name: string, initialVideo?: Video): Promise<Playlist> {
  const current = await getPlaylists();
  const now = Date.now();
  const newPlaylist: Playlist = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    name: name.trim(),
    videos: initialVideo ? [initialVideo] : [],
    createdAt: now,
    updatedAt: now,
  };

  await writeArray(KEYS.PLAYLISTS, [newPlaylist, ...current]);
  return newPlaylist;
}

export async function renamePlaylist(playlistId: string, newName: string): Promise<Playlist[]> {
  const current = await getPlaylists();
  const updated = current.map((pl) =>
    pl.id === playlistId ? { ...pl, name: newName.trim(), updatedAt: Date.now() } : pl,
  );
  await writeArray(KEYS.PLAYLISTS, updated);
  return updated;
}

export async function deletePlaylist(playlistId: string): Promise<Playlist[]> {
  const current = await getPlaylists();
  const updated = current.filter((pl) => pl.id !== playlistId);
  await writeArray(KEYS.PLAYLISTS, updated);
  return updated;
}

export async function addVideoToPlaylist(
  playlistId: string,
  video: Video,
): Promise<{ added: boolean; playlists: Playlist[] }> {
  const current = await getPlaylists();
  let added = false;

  const updated = current.map((pl) => {
    if (pl.id !== playlistId) return pl;
    if (pl.videos.some((v) => v.id === video.id)) {
      return pl;
    }
    added = true;
    return {
      ...pl,
      videos: [video, ...pl.videos],
      updatedAt: Date.now(),
    };
  });

  if (added) {
    await writeArray(KEYS.PLAYLISTS, updated);
  }

  return { added, playlists: updated };
}

export async function removeVideoFromPlaylist(playlistId: string, videoId: string): Promise<Playlist[]> {
  const current = await getPlaylists();
  const updated = current.map((pl) =>
    pl.id === playlistId ? { ...pl, videos: pl.videos.filter((v) => v.id !== videoId), updatedAt: Date.now() } : pl,
  );
  await writeArray(KEYS.PLAYLISTS, updated);
  return updated;
}

export async function saveYouTubePlaylist(
  name: string,
  videos: Video[],
  sourcePlaylistId?: string,
  sourcePlaylistUrl?: string,
): Promise<{ updated: boolean; playlist: Playlist; playlists: Playlist[] }> {
  const current = await getPlaylists();
  const now = Date.now();
  const cleanName = name.trim() || "Saved Playlist";

  const existing = sourcePlaylistId ? current.find((pl) => pl.sourcePlaylistId === sourcePlaylistId) : undefined;

  if (existing) {
    const existingIds = new Set(existing.videos.map((v) => v.id));
    const mergedVideos = [...existing.videos, ...videos.filter((v) => !existingIds.has(v.id))];
    const updatedPlaylist: Playlist = {
      ...existing,
      videos: mergedVideos.length > 0 ? mergedVideos : videos,
      sourcePlaylistUrl: sourcePlaylistUrl || existing.sourcePlaylistUrl,
      updatedAt: now,
    };
    const updatedPlaylists = current.map((pl) => (pl.id === existing.id ? updatedPlaylist : pl));
    await writeArray(KEYS.PLAYLISTS, updatedPlaylists);
    return { updated: true, playlist: updatedPlaylist, playlists: updatedPlaylists };
  }

  const newPlaylist: Playlist = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    name: cleanName,
    videos,
    createdAt: now,
    updatedAt: now,
    sourcePlaylistId,
    sourcePlaylistUrl,
  };

  const updatedPlaylists = [newPlaylist, ...current];
  await writeArray(KEYS.PLAYLISTS, updatedPlaylists);
  return { updated: false, playlist: newPlaylist, playlists: updatedPlaylists };
}
