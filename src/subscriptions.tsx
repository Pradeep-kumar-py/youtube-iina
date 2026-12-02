import {
  Action,
  ActionPanel,
  Grid,
  Icon,
  Toast,
  getPreferenceValues,
  open,
  showToast,
} from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ManageChannels } from "./ManageChannels";
import {
  addRecentVideo,
  addVideoToPlaylist,
  getLikedVideos,
  getPlaylists,
  getSubscribedChannels,
  toggleLikedVideo,
  unsubscribeChannel,
} from "./storage";
import { Playlist, Preferences, SubscribedChannel, Video } from "./types";
import { VideoGridItem } from "./VideoGridItem";
import { fetchSubscriptionsFeed, playPlaylistInIINA } from "./ytdlp";

export default function SubscriptionsCommand() {
  const prefs = getPreferenceValues<Preferences>();
  const columns = parseInt(prefs.gridColumns || "5", 10);

  const [searchText, setSearchText] = useState("");
  const [selectedChannelId, setSelectedChannelId] = useState<string>("all");
  const [channels, setChannels] = useState<SubscribedChannel[]>([]);
  const [feedVideos, setFeedVideos] = useState<Video[]>([]);
  const [likedVideos, setLikedVideos] = useState<Video[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Load subscriptions, liked videos, and playlists, then fetch RSS feeds
  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);

    Promise.all([getSubscribedChannels(), getLikedVideos(), getPlaylists()])
      .then(async ([savedChannels, liked, savedPlaylists]) => {
        if (controller.signal.aborted) return;
        setChannels(savedChannels);
        setLikedVideos(liked);
        setPlaylists(savedPlaylists);

        if (savedChannels.length === 0) {
          setFeedVideos([]);
          setIsLoading(false);
          return;
        }

        const videos = await fetchSubscriptionsFeed(savedChannels, controller.signal);
        if (!controller.signal.aborted) {
          setFeedVideos(videos);
          setIsLoading(false);
        }
      })
      .catch((error: Error) => {
        if (error.name !== "AbortError") {
          setIsLoading(false);
          showToast({
            style: Toast.Style.Failure,
            title: "Failed to load subscriptions",
            message: error.message,
          });
        }
      });

    return () => controller.abort();
  }, [refreshTrigger]);

  const likedIds = useMemo(() => new Set(likedVideos.map((v) => v.id)), [likedVideos]);
  const subscribedIds = useMemo(() => new Set(channels.map((c) => c.id)), [channels]);

  const displayedVideos = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return feedVideos.filter((video) => {
      if (selectedChannelId !== "all" && video.channelId !== selectedChannelId) {
        return false;
      }
      if (!q) return true;
      return video.title.toLowerCase().includes(q) || video.channel.toLowerCase().includes(q);
    });
  }, [feedVideos, selectedChannelId, searchText]);

  const handlePlayInIINA = useCallback(async (video: Video) => {
    await addRecentVideo(video);
    await open(video.url, "com.colliderli.iina");
  }, []);

  const handlePlayAllInIINA = useCallback(async () => {
    if (displayedVideos.length === 0) return;
    const activeChannel = channels.find((c) => c.id === selectedChannelId);
    const label = activeChannel ? activeChannel.title : "subscriptions";

    await showToast({
      style: Toast.Style.Animated,
      title: `Queuing ${displayedVideos.length} video${displayedVideos.length === 1 ? "" : "s"} in IINA...`,
    });
    await playPlaylistInIINA(displayedVideos, label);
  }, [displayedVideos, channels, selectedChannelId]);

  const handleOpenInBrowser = useCallback(async (video: Video) => {
    await addRecentVideo(video);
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
      const targetId =
        video.channelId || channels.find((c) => c.title.toLowerCase() === video.channel.toLowerCase())?.id;
      if (!targetId) return;

      const updatedChannels = await unsubscribeChannel(targetId);
      setChannels(updatedChannels);
      setFeedVideos((prev) => prev.filter((v) => v.channelId !== targetId));
      if (selectedChannelId === targetId) {
        setSelectedChannelId("all");
      }

      await showToast({
        style: Toast.Style.Success,
        title: `Unsubscribed from ${video.channel}`,
      });
    },
    [channels, selectedChannelId]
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

  const handleChannelsChanged = useCallback((updatedChannels: SubscribedChannel[]) => {
    setChannels(updatedChannels);
    setRefreshTrigger((n) => n + 1);
  }, []);

  return (
    <Grid
      columns={columns}
      aspectRatio="16/9"
      fit={Grid.Fit.Fill}
      isLoading={isLoading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Filter subscription videos..."
      searchBarAccessory={
        <Grid.Dropdown
          tooltip="Filter by Channel"
          value={selectedChannelId}
          onChange={setSelectedChannelId}
        >
          <Grid.Dropdown.Item
            title={`All Subscriptions (${channels.length})`}
            value="all"
            icon={Icon.Video}
          />
          <Grid.Dropdown.Section title="Channels">
            {channels.map((ch) => (
              <Grid.Dropdown.Item key={ch.id} title={ch.title} value={ch.id} icon={Icon.Person} />
            ))}
          </Grid.Dropdown.Section>
        </Grid.Dropdown>
      }
    >
      {displayedVideos.length === 0 && !isLoading ? (
        <Grid.EmptyView
          icon={Icon.Video}
          title={channels.length === 0 ? "No Subscriptions Yet" : "No Matching Videos"}
          description={
            channels.length === 0
              ? "Subscribe to channels from Search Videos (⌘⇧S), or press Enter to import subscriptions.csv."
              : "Try clearing your search filter or pressing ⌘R to refresh."
          }
          actions={
            <ActionPanel>
              <Action.Push
                title="Manage Subscriptions"
                icon={Icon.Person}
                target={<ManageChannels onChannelsChanged={handleChannelsChanged} />}
              />
              <Action
                title="Refresh Feed"
                icon={Icon.ArrowClockwise}
                shortcut={{ modifiers: ["cmd"], key: "r" }}
                onAction={() => setRefreshTrigger((n) => n + 1)}
              />
            </ActionPanel>
          }
        />
      ) : (
        displayedVideos.map((video) => (
          <VideoGridItem
            key={video.id}
            video={video}
            isLiked={likedIds.has(video.id)}
            isSubscribed={video.channelId ? subscribedIds.has(video.channelId) : true}
            playlists={playlists}
            onPlayInIINA={handlePlayInIINA}
            onOpenInBrowser={handleOpenInBrowser}
            onToggleLike={handleToggleLike}
            onToggleSubscribe={handleToggleSubscribe}
            onAddToPlaylist={handleAddToPlaylist}
            onPlaylistCreated={handlePlaylistCreated}
            extraActions={
              <>
                <Action
                  title={`Play All (${displayedVideos.length}) in IINA`}
                  icon={Icon.PlayFilled}
                  shortcut={{ modifiers: ["cmd", "shift"], key: "enter" }}
                  onAction={handlePlayAllInIINA}
                />
                <Action.Push
                  title="Manage Subscriptions"
                  icon={Icon.Person}
                  shortcut={{ modifiers: ["cmd", "shift"], key: "m" }}
                  target={<ManageChannels onChannelsChanged={handleChannelsChanged} />}
                />
                <Action
                  title="Refresh Feed"
                  icon={Icon.ArrowClockwise}
                  shortcut={{ modifiers: ["cmd"], key: "r" }}
                  onAction={() => setRefreshTrigger((n) => n + 1)}
                />
              </>
            }
          />
        ))
      )}
    </Grid>
  );
}