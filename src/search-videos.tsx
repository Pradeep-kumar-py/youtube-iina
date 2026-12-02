import {
  Action,
  Grid,
  Icon,
  Toast,
  getPreferenceValues,
  open,
  showToast,
} from "@raycast/api";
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
  subscribeChannel,
  toggleLikedVideo,
  unsubscribeChannel,
} from "./storage";
import { Playlist, Preferences, SortOrder, SubscribedChannel, Video } from "./types";
import { VideoGridItem } from "./VideoGridItem";
import { isYouTubeUrl, resolveChannelId, searchVideos } from "./ytdlp";

function extractVideoIdFromUrl(rawUrl: string): string {
  const match = rawUrl.match(/(?:v=|\/shorts\/|\/live\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : "direct-url";
}

export default function SearchVideosCommand() {
  const prefs = getPreferenceValues<Preferences>();
  const columns = parseInt(prefs.gridColumns || "5", 10);

  const [searchText, setSearchText] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("relevance");
  const [results, setResults] = useState<Video[]>([]);
  const [recentVideos, setRecentVideos] = useState<Video[]>([]);
  const [likedVideos, setLikedVideos] = useState<Video[]>([]);
  const [subscribedChannels, setSubscribedChannels] = useState<SubscribedChannel[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Hydrate local state on mount
  useEffect(() => {
    Promise.all([
      getRecentVideos(),
      getLikedVideos(),
      getSubscribedChannels(),
      getPlaylists(),
    ]).then(([recents, liked, channels, savedPlaylists]) => {
      setRecentVideos(recents);
      setLikedVideos(liked);
      setSubscribedChannels(channels);
      setPlaylists(savedPlaylists);
    });
  }, []);

  const likedIds = useMemo(() => new Set(likedVideos.map((v) => v.id)), [likedVideos]);
  const subscribedIds = useMemo(() => new Set(subscribedChannels.map((c) => c.id)), [subscribedChannels]);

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

  const handleToggleLike = useCallback(async (video: Video) => {
    const { liked, videos } = await toggleLikedVideo(video);
    setLikedVideos(videos);
    await showToast({
      style: Toast.Style.Success,
      title: liked ? "Added to Liked Videos" : "Removed from Liked Videos",
    });
  }, []);

  const handleToggleSubscribe = useCallback(
    async (video: Video) => {
      const existingById = video.channelId
        ? subscribedChannels.find((c) => c.id === video.channelId)
        : subscribedChannels.find((c) => c.title.toLowerCase() === video.channel.toLowerCase());

      if (existingById) {
        const updated = await unsubscribeChannel(existingById.id);
        setSubscribedChannels(updated);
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
      // Cache resolved channelId on current results so future toggles are instant
      setResults((prev) => prev.map((v) => (v.id === video.id ? { ...v, channelId: resolvedId } : v)));

      toast.style = added ? Toast.Style.Success : Toast.Style.Animated;
      toast.title = added ? `Subscribed to ${video.channel}` : `Already subscribed to ${video.channel}`;
    },
    [subscribedChannels]
  );

  const handleAddToPlaylist = useCallback(
    async (playlistId: string, video: Video) => {
      const targetPlaylist = playlists.find((p) => p.id === playlistId);
      const { added, playlists: updated } = await addVideoToPlaylist(playlistId, video);
      setPlaylists(updated);

      await showToast({
        style: added ? Toast.Style.Success : Toast.Style.Animated,
        title: added
          ? `Added to "${targetPlaylist?.name || "Playlist"}"`
          : `Already in "${targetPlaylist?.name || "Playlist"}"`,
      });
    },
    [playlists]
  );

  const handlePlaylistCreated = useCallback((created: Playlist) => {
    setPlaylists((prev) => [created, ...prev]);
  }, []);

  const handleRemoveRecent = useCallback(async (videoId: string) => {
    const updated = await removeRecentVideo(videoId);
    setRecentVideos(updated);
  }, []);

  const handleClearRecents = useCallback(async () => {
    await clearRecentVideos();
    setRecentVideos([]);
    await showToast({ style: Toast.Style.Success, title: "Recent videos cleared" });
  }, []);

  // Run debounced yt-dlp search when query or sort order changes
  useEffect(() => {
    const query = searchText.trim();
    if (!query) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    if (isYouTubeUrl(query)) {
      const normalizedUrl = query.startsWith("http") ? query : `https://${query}`;
      const id = extractVideoIdFromUrl(normalizedUrl);
      setResults([
        {
          id,
          title: normalizedUrl,
          url: normalizedUrl,
          channel: "Direct YouTube Link",
          thumbnail: id !== "direct-url" ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "",
        },
      ]);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setIsLoading(true);
      searchVideos(query, sortOrder, controller.signal)
        .then((videos) => {
          setResults(videos);
          setIsLoading(false);
        })
        .catch((error: Error) => {
          if (error.name !== "AbortError") {
            setIsLoading(false);
            showToast({
              style: Toast.Style.Failure,
              title: "Search failed",
              message: error.message,
            });
          }
        });
    }, 500);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchText, sortOrder]);

  const isShowingRecents = searchText.trim() === "" && prefs.showRecentVideos && recentVideos.length > 0;
  const displayedVideos = searchText.trim() === "" ? (prefs.showRecentVideos ? recentVideos : []) : results;

  return (
    <Grid
      columns={columns}
      aspectRatio="16/9"
      fit={Grid.Fit.Fill}
      isLoading={isLoading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Search YouTube or paste URL..."
      searchBarAccessory={
        <Grid.Dropdown
          tooltip="Sort Results"
          value={sortOrder}
          onChange={(newValue) => setSortOrder(newValue as SortOrder)}
        >
          <Grid.Dropdown.Item title="Relevance" value="relevance" icon={Icon.MagnifyingGlass} />
          <Grid.Dropdown.Item title="Upload Date" value="date" icon={Icon.Calendar} />
          <Grid.Dropdown.Item title="View Count" value="views" icon={Icon.Eye} />
        </Grid.Dropdown>
      }
    >
      {displayedVideos.length === 0 && !isLoading ? (
        <Grid.EmptyView
          icon={Icon.Video}
          title="Search YouTube"
          description="Type a query above or paste a YouTube link to play directly in IINA."
        />
      ) : (
        <Grid.Section title={isShowingRecents ? "Recent Videos" : undefined}>
          {displayedVideos.map((video) => {
            const isSubscribed = video.channelId
              ? subscribedIds.has(video.channelId)
              : subscribedChannels.some((c) => c.title.toLowerCase() === video.channel.toLowerCase());

            return (
              <VideoGridItem
                key={video.id}
                video={video}
                isLiked={likedIds.has(video.id)}
                isSubscribed={isSubscribed}
                playlists={playlists}
                onPlayInIINA={handlePlayInIINA}
                onOpenInBrowser={handleOpenInBrowser}
                onToggleLike={handleToggleLike}
                onToggleSubscribe={handleToggleSubscribe}
                onAddToPlaylist={handleAddToPlaylist}
                onPlaylistCreated={handlePlaylistCreated}
                extraActions={
                  isShowingRecents ? (
                    <>
                      <Action
                        title="Remove from Recent Videos"
                        icon={Icon.Trash}
                        style={Action.Style.Destructive}
                        shortcut={{ modifiers: ["ctrl"], key: "x" }}
                        onAction={() => handleRemoveRecent(video.id)}
                      />
                      <Action
                        title="Clear All Recent Videos"
                        icon={Icon.Trash}
                        style={Action.Style.Destructive}
                        onAction={handleClearRecents}
                      />
                    </>
                  ) : undefined
                }
              />
            );
          })}
        </Grid.Section>
      )}
    </Grid>
  );
}