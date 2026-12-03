import { Action, ActionPanel, Grid, Icon, Keyboard, Toast, getPreferenceValues, showToast } from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Playlist, Preferences, SubscribedChannel, Video, YouTubePlaylist } from "./types";
import { useVideoLibrary } from "./useVideoLibrary";
import { VideoGridItem } from "./VideoGridItem";
import { fetchPlaylistVideos, playPlaylistInIINA } from "./ytdlp";

interface YouTubePlaylistViewProps {
  playlist: YouTubePlaylist;
  initialLikedVideos?: Video[];
  initialSubscribedChannels?: SubscribedChannel[];
  initialPlaylists?: Playlist[];
  onLikedChange?: (videos: Video[]) => void;
  onSubscribedChange?: (channels: SubscribedChannel[]) => void;
  onPlaylistsChange?: (playlists: Playlist[]) => void;
}

export function YouTubePlaylistView({
  playlist,
  initialLikedVideos,
  initialSubscribedChannels,
  initialPlaylists,
  onLikedChange,
  onSubscribedChange,
  onPlaylistsChange,
}: YouTubePlaylistViewProps) {
  const prefs = getPreferenceValues<Preferences>();
  const columns = parseInt(prefs.gridColumns || "5", 10);

  const [playlistInfo, setPlaylistInfo] = useState<YouTubePlaylist>(playlist);
  const [videos, setVideos] = useState<Video[]>([]);
  const [searchText, setSearchText] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  const {
    playlists,
    likedIds,
    isChannelSubscribed,
    handlePlayInIINA,
    handleOpenInBrowser,
    handleToggleLike,
    handleToggleSubscribe,
    handleAddToPlaylist,
    handlePlaylistCreated,
    handleSaveYouTubePlaylist,
  } = useVideoLibrary({
    initialLikedVideos,
    initialSubscribedChannels,
    initialPlaylists,
    onLikedChange,
    onSubscribedChange,
    onPlaylistsChange,
  });

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError(null);

    fetchPlaylistVideos(playlist.url, controller.signal)
      .then(({ playlist: loadedPlaylist, videos: loadedVideos }) => {
        if (controller.signal.aborted) return;
        setPlaylistInfo((prev) => ({
          ...prev,
          ...loadedPlaylist,
          title: loadedPlaylist.title || prev.title,
          channel: loadedPlaylist.channel || prev.channel,
        }));
        setVideos(loadedVideos);
        setIsLoading(false);
      })
      .catch((error: Error) => {
        if (error.name !== "AbortError") {
          setIsLoading(false);
          setLoadError(error.message);
          showToast({
            style: Toast.Style.Failure,
            title: "Failed to load playlist",
            message: error.message,
          });
        }
      });

    return () => controller.abort();
  }, [playlist.url, reloadTrigger]);

  const displayedVideos = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter((v) => v.title.toLowerCase().includes(q) || v.channel.toLowerCase().includes(q));
  }, [videos, searchText]);

  const savedPlaylist = useMemo(
    () => playlists.find((p) => p.sourcePlaylistId === playlistInfo.id),
    [playlists, playlistInfo.id],
  );

  const handleOpenEntirePlaylistInIINA = useCallback(async () => {
    if (videos.length === 0) return;
    await showToast({
      style: Toast.Style.Animated,
      title: `Queuing ${videos.length} video${videos.length === 1 ? "" : "s"} in IINA...`,
    });
    await playPlaylistInIINA(videos, playlistInfo.title);
  }, [videos, playlistInfo.title]);

  const handleSavePlaylist = useCallback(async () => {
    if (videos.length === 0) return;
    const { updated, playlist: saved } = await handleSaveYouTubePlaylist(
      playlistInfo.title,
      videos,
      playlistInfo.id,
      playlistInfo.url,
    );
    await showToast({
      style: Toast.Style.Success,
      title: updated ? `Updated "${saved.name}" in Library` : `Saved "${saved.name}" to Library`,
      message: `${saved.videos.length} video${saved.videos.length === 1 ? "" : "s"}`,
    });
  }, [videos, playlistInfo.title, playlistInfo.id, playlistInfo.url, handleSaveYouTubePlaylist]);

  const handleChannelResolved = useCallback((videoId: string, channelId: string) => {
    setVideos((prev) => prev.map((v) => (v.id === videoId ? { ...v, channelId } : v)));
  }, []);

  const playlistLevelActions = (
    <>
      <Action
        title={`Open Entire Playlist in IINA (${videos.length})`}
        icon={Icon.PlayFilled}
        shortcut={{ modifiers: ["cmd", "shift"], key: "enter" }}
        onAction={handleOpenEntirePlaylistInIINA}
      />
      <Action
        title={savedPlaylist ? "Update Saved Playlist ✓" : "Save Playlist to Library"}
        icon={savedPlaylist ? Icon.CheckCircle : Icon.Bookmark}
        shortcut={Keyboard.Shortcut.Common.Save}
        onAction={handleSavePlaylist}
      />
      <Action.OpenInBrowser
        title="Open Playlist in Browser"
        url={playlistInfo.url}
        shortcut={Keyboard.Shortcut.Common.OpenWith}
      />
      <Action.CopyToClipboard
        title="Copy Playlist URL"
        content={playlistInfo.url}
        shortcut={Keyboard.Shortcut.Common.Copy}
      />
    </>
  );

  return (
    <Grid
      columns={columns}
      aspectRatio="16/9"
      fit={Grid.Fit.Fill}
      isLoading={isLoading}
      navigationTitle={videos.length > 0 ? `${playlistInfo.title} (${videos.length})` : playlistInfo.title}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder={`Filter videos in "${playlistInfo.title}"...`}
    >
      {displayedVideos.length === 0 && !isLoading ? (
        <Grid.EmptyView
          icon={loadError ? Icon.ExclamationMark : Icon.List}
          title={
            loadError ? "Could Not Load Playlist" : videos.length === 0 ? "Playlist is Empty" : "No Matching Videos"
          }
          description={
            loadError
              ? loadError
              : videos.length === 0
                ? "No playable videos were found in this playlist."
                : "Try clearing your search filter."
          }
          actions={
            <ActionPanel>
              <Action title="Retry" icon={Icon.ArrowClockwise} onAction={() => setReloadTrigger((n) => n + 1)} />
              <Action.OpenInBrowser title="Open Playlist in Browser" url={playlistInfo.url} />
            </ActionPanel>
          }
        />
      ) : (
        displayedVideos.map((video) => (
          <VideoGridItem
            key={video.id}
            video={video}
            isLiked={likedIds.has(video.id)}
            isSubscribed={isChannelSubscribed(video)}
            playlists={playlists}
            onPlayInIINA={handlePlayInIINA}
            onOpenInBrowser={handleOpenInBrowser}
            onToggleLike={handleToggleLike}
            onToggleSubscribe={(v) => handleToggleSubscribe(v, handleChannelResolved)}
            onAddToPlaylist={handleAddToPlaylist}
            onPlaylistCreated={handlePlaylistCreated}
            extraActionsTitle="Playlist"
            extraActions={playlistLevelActions}
          />
        ))
      )}
    </Grid>
  );
}
