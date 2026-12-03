import { Toast, open, showToast } from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addRecentVideo,
  addVideoToPlaylist,
  clearRecentVideos,
  getLikedVideos,
  getPlaylists,
  getRecentVideos,
  getSubscribedChannels,
  removeRecentVideo,
  saveYouTubePlaylist,
  subscribeChannel,
  toggleLikedVideo,
  unsubscribeChannel,
} from "./storage";
import { Playlist, SubscribedChannel, Video } from "./types";
import { resolveChannelId } from "./ytdlp";

interface UseVideoLibraryOptions {
  initialLikedVideos?: Video[];
  initialSubscribedChannels?: SubscribedChannel[];
  initialPlaylists?: Playlist[];
  onLikedChange?: (videos: Video[]) => void;
  onSubscribedChange?: (channels: SubscribedChannel[]) => void;
  onPlaylistsChange?: (playlists: Playlist[]) => void;
}

export function useVideoLibrary(options: UseVideoLibraryOptions = {}) {
  const {
    initialLikedVideos,
    initialSubscribedChannels,
    initialPlaylists,
    onLikedChange,
    onSubscribedChange,
    onPlaylistsChange,
  } = options;

  const [recentVideos, setRecentVideos] = useState<Video[]>([]);
  const [likedVideos, setLikedVideos] = useState<Video[]>(initialLikedVideos ?? []);
  const [subscribedChannels, setSubscribedChannels] = useState<SubscribedChannel[]>(initialSubscribedChannels ?? []);
  const [playlists, setPlaylists] = useState<Playlist[]>(initialPlaylists ?? []);

  useEffect(() => {
    Promise.all([getRecentVideos(), getLikedVideos(), getSubscribedChannels(), getPlaylists()]).then(
      ([recents, liked, channels, savedPlaylists]) => {
        setRecentVideos(recents);
        setLikedVideos(liked);
        setSubscribedChannels(channels);
        setPlaylists(savedPlaylists);
      },
    );
  }, []);

  const likedIds = useMemo(() => new Set(likedVideos.map((v) => v.id)), [likedVideos]);
  const subscribedIds = useMemo(() => new Set(subscribedChannels.map((c) => c.id)), [subscribedChannels]);

  const isChannelSubscribed = useCallback(
    (video: Video) =>
      video.channelId
        ? subscribedIds.has(video.channelId)
        : subscribedChannels.some((c) => c.title.toLowerCase() === video.channel.toLowerCase()),
    [subscribedIds, subscribedChannels],
  );

  const handlePlayInIINA = useCallback(async (video: Video) => {
    const updated = await addRecentVideo(video);
    setRecentVideos(updated);
    await open(video.url, "com.colliderli.iina");
  }, []);

  const handleOpenInBrowser = useCallback(async (video: Video) => {
    const updated = await addRecentVideo(video);
    setRecentVideos(updated);
    await open(video.url);
  }, []);

  const handleToggleLike = useCallback(
    async (video: Video) => {
      const { liked, videos } = await toggleLikedVideo(video);
      setLikedVideos(videos);
      onLikedChange?.(videos);
      await showToast({
        style: Toast.Style.Success,
        title: liked ? "Added to Liked Videos" : "Removed from Liked Videos",
      });
    },
    [onLikedChange],
  );

  const handleToggleSubscribe = useCallback(
    async (video: Video, onChannelResolved?: (videoId: string, channelId: string) => void) => {
      const existingById = video.channelId
        ? subscribedChannels.find((c) => c.id === video.channelId)
        : subscribedChannels.find((c) => c.title.toLowerCase() === video.channel.toLowerCase());

      if (existingById) {
        const updated = await unsubscribeChannel(existingById.id);
        setSubscribedChannels(updated);
        onSubscribedChange?.(updated);
        await showToast({
          style: Toast.Style.Success,
          title: `Unsubscribed from ${existingById.title}`,
        });
        return;
      }

      const toast = await showToast({
        style: Toast.Style.Animated,
        title: `Subscribing to ${video.channel}...`,
      });

      const resolvedId = await resolveChannelId(video);
      if (!resolvedId) {
        toast.style = Toast.Style.Failure;
        toast.title = "Could not resolve channel ID";
        toast.message = "Try opening Video Details (⌘+Enter) first and subscribing from there.";
        return;
      }

      const { added, channels } = await subscribeChannel({
        id: resolvedId,
        title: video.channel,
        url: video.channelUrl || `https://www.youtube.com/channel/${resolvedId}`,
      });

      setSubscribedChannels(channels);
      onSubscribedChange?.(channels);
      onChannelResolved?.(video.id, resolvedId);

      toast.style = added ? Toast.Style.Success : Toast.Style.Animated;
      toast.title = added ? `Subscribed to ${video.channel}` : `Already subscribed to ${video.channel}`;
    },
    [subscribedChannels, onSubscribedChange],
  );

  const handleAddToPlaylist = useCallback(
    async (playlistId: string, video: Video) => {
      const targetPlaylist = playlists.find((p) => p.id === playlistId);
      const { added, playlists: updated } = await addVideoToPlaylist(playlistId, video);
      setPlaylists(updated);
      onPlaylistsChange?.(updated);

      await showToast({
        style: added ? Toast.Style.Success : Toast.Style.Animated,
        title: added
          ? `Added to "${targetPlaylist?.name || "Playlist"}"`
          : `Already in "${targetPlaylist?.name || "Playlist"}"`,
      });
    },
    [playlists, onPlaylistsChange],
  );

  const handlePlaylistCreated = useCallback(
    (created: Playlist) => {
      setPlaylists((prev) => {
        const next = [created, ...prev];
        onPlaylistsChange?.(next);
        return next;
      });
    },
    [onPlaylistsChange],
  );

  const handleSaveYouTubePlaylist = useCallback(
    async (name: string, videos: Video[], sourcePlaylistId?: string, sourcePlaylistUrl?: string) => {
      const result = await saveYouTubePlaylist(name, videos, sourcePlaylistId, sourcePlaylistUrl);
      setPlaylists(result.playlists);
      onPlaylistsChange?.(result.playlists);
      return result;
    },
    [onPlaylistsChange],
  );

  const handleRemoveRecent = useCallback(async (videoId: string) => {
    const updated = await removeRecentVideo(videoId);
    setRecentVideos(updated);
  }, []);

  const handleClearRecents = useCallback(async () => {
    await clearRecentVideos();
    setRecentVideos([]);
    await showToast({ style: Toast.Style.Success, title: "Recent videos cleared" });
  }, []);

  return {
    recentVideos,
    likedVideos,
    setLikedVideos,
    subscribedChannels,
    setSubscribedChannels,
    playlists,
    setPlaylists,
    likedIds,
    subscribedIds,
    isChannelSubscribed,
    handlePlayInIINA,
    handleOpenInBrowser,
    handleToggleLike,
    handleToggleSubscribe,
    handleAddToPlaylist,
    handlePlaylistCreated,
    handleSaveYouTubePlaylist,
    handleRemoveRecent,
    handleClearRecents,
  };
}
