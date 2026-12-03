import {
  Action,
  ActionPanel,
  Alert,
  Form,
  Grid,
  Icon,
  Toast,
  confirmAlert,
  getPreferenceValues,
  open,
  showToast,
  useNavigation,
} from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addRecentVideo,
  addVideoToPlaylist,
  deletePlaylist,
  getLikedVideos,
  getPlaylists,
  getSubscribedChannels,
  removeLikedVideo,
  removeVideoFromPlaylist,
  renamePlaylist,
  subscribeChannel,
  toggleLikedVideo,
  unsubscribeChannel,
} from "./storage";
import { Playlist, Preferences, SubscribedChannel, Video } from "./types";
import { CreatePlaylistForm, VideoGridItem } from "./VideoGridItem";
import { playPlaylistInIINA, resolveChannelId } from "./ytdlp";

const LIKED_FOLDER_ID = "liked";

interface RenamePlaylistFormProps {
  playlist: Playlist;
  onRenamed: (updatedPlaylists: Playlist[]) => void;
}

function RenamePlaylistForm({ playlist, onRenamed }: RenamePlaylistFormProps) {
  const { pop } = useNavigation();
  const [nameError, setNameError] = useState<string | undefined>();

  async function handleSubmit(values: { name: string }) {
    const trimmed = values.name?.trim();
    if (!trimmed) {
      setNameError("Playlist name cannot be empty");
      return;
    }

    const updated = await renamePlaylist(playlist.id, trimmed);
    onRenamed(updated);
    await showToast({
      style: Toast.Style.Success,
      title: `Renamed to "${trimmed}"`,
    });
    pop();
  }

  return (
    <Form
      navigationTitle="Rename Playlist"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save Name" icon={Icon.Pencil} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="name"
        title="Playlist Name"
        defaultValue={playlist.name}
        error={nameError}
        onChange={() => {
          if (nameError) setNameError(undefined);
        }}
      />
    </Form>
  );
}

export default function LibraryCommand() {
  const prefs = getPreferenceValues<Preferences>();
  const columns = parseInt(prefs.gridColumns || "5", 10);

  const [searchText, setSearchText] = useState("");
  const [selectedFolderId, setSelectedFolderId] = useState<string>(LIKED_FOLDER_ID);
  const [likedVideos, setLikedVideos] = useState<Video[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [subscribedChannels, setSubscribedChannels] = useState<SubscribedChannel[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    Promise.all([getLikedVideos(), getPlaylists(), getSubscribedChannels()]).then(
      ([liked, savedPlaylists, channels]) => {
        setLikedVideos(liked);
        setPlaylists(savedPlaylists);
        setSubscribedChannels(channels);
        setIsLoading(false);
      },
    );
  }, []);

  const activePlaylist = useMemo(
    () => (selectedFolderId === LIKED_FOLDER_ID ? undefined : playlists.find((p) => p.id === selectedFolderId)),
    [selectedFolderId, playlists],
  );

  const currentFolderName = selectedFolderId === LIKED_FOLDER_ID ? "Liked Videos" : activePlaylist?.name || "Playlist";

  const rawFolderVideos = useMemo(() => {
    if (selectedFolderId === LIKED_FOLDER_ID) return likedVideos;
    return activePlaylist?.videos || [];
  }, [selectedFolderId, likedVideos, activePlaylist]);

  const displayedVideos = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rawFolderVideos;
    return rawFolderVideos.filter((v) => v.title.toLowerCase().includes(q) || v.channel.toLowerCase().includes(q));
  }, [rawFolderVideos, searchText]);

  const likedIds = useMemo(() => new Set(likedVideos.map((v) => v.id)), [likedVideos]);
  const subscribedIds = useMemo(() => new Set(subscribedChannels.map((c) => c.id)), [subscribedChannels]);

  const handlePlayInIINA = useCallback(async (video: Video) => {
    await addRecentVideo(video);
    await open(video.url, "com.colliderli.iina");
  }, []);

  const handlePlayAllInIINA = useCallback(async () => {
    if (displayedVideos.length === 0) return;
    await showToast({
      style: Toast.Style.Animated,
      title: `Queuing ${displayedVideos.length} video${displayedVideos.length === 1 ? "" : "s"} in IINA...`,
    });
    await playPlaylistInIINA(displayedVideos, currentFolderName);
  }, [displayedVideos, currentFolderName]);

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
        return;
      }

      const { added, channels } = await subscribeChannel({
        id: resolvedId,
        title: video.channel,
        url: video.channelUrl || `https://www.youtube.com/channel/${resolvedId}`,
      });

      setSubscribedChannels(channels);
      toast.style = added ? Toast.Style.Success : Toast.Style.Animated;
      toast.title = added ? `Subscribed to ${video.channel}` : `Already subscribed to ${video.channel}`;
    },
    [subscribedChannels],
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
    [playlists],
  );

  const handlePlaylistCreated = useCallback((created: Playlist) => {
    setPlaylists((prev) => [created, ...prev]);
    setSelectedFolderId(created.id);
  }, []);

  const handleRemoveFromCurrentFolder = useCallback(
    async (videoId: string) => {
      if (selectedFolderId === LIKED_FOLDER_ID) {
        const updated = await removeLikedVideo(videoId);
        setLikedVideos(updated);
        await showToast({ style: Toast.Style.Success, title: "Removed from Liked Videos" });
      } else if (activePlaylist) {
        const updated = await removeVideoFromPlaylist(activePlaylist.id, videoId);
        setPlaylists(updated);
        await showToast({ style: Toast.Style.Success, title: `Removed from "${activePlaylist.name}"` });
      }
    },
    [selectedFolderId, activePlaylist],
  );

  const handleDeleteCurrentPlaylist = useCallback(async () => {
    if (!activePlaylist) return;

    const confirmed = await confirmAlert({
      title: `Delete "${activePlaylist.name}"?`,
      message: "This will delete the playlist folder. Your Liked Videos and Subscriptions will not be affected.",
      primaryAction: {
        title: "Delete Playlist",
        style: Alert.ActionStyle.Destructive,
      },
    });

    if (!confirmed) return;

    const updated = await deletePlaylist(activePlaylist.id);
    setPlaylists(updated);
    setSelectedFolderId(LIKED_FOLDER_ID);
    await showToast({
      style: Toast.Style.Success,
      title: `Deleted "${activePlaylist.name}"`,
    });
  }, [activePlaylist]);

  return (
    <Grid
      columns={columns}
      aspectRatio="16/9"
      fit={Grid.Fit.Fill}
      isLoading={isLoading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder={`Filter ${currentFolderName}...`}
      searchBarAccessory={
        <Grid.Dropdown tooltip="Select Folder" value={selectedFolderId} onChange={setSelectedFolderId}>
          <Grid.Dropdown.Item
            title={`Liked Videos (${likedVideos.length})`}
            value={LIKED_FOLDER_ID}
            icon={Icon.Heart}
          />
          {playlists.length > 0 && (
            <Grid.Dropdown.Section title="Playlists">
              {playlists.map((pl) => (
                <Grid.Dropdown.Item
                  key={pl.id}
                  title={`${pl.name} (${pl.videos.length})`}
                  value={pl.id}
                  icon={Icon.Folder}
                />
              ))}
            </Grid.Dropdown.Section>
          )}
        </Grid.Dropdown>
      }
    >
      {displayedVideos.length === 0 && !isLoading ? (
        <Grid.EmptyView
          icon={selectedFolderId === LIKED_FOLDER_ID ? Icon.Heart : Icon.Folder}
          title={rawFolderVideos.length === 0 ? `${currentFolderName} is Empty` : "No Matching Videos"}
          description={
            rawFolderVideos.length === 0
              ? selectedFolderId === LIKED_FOLDER_ID
                ? "Press ⌘L on any video in Search or Subscriptions to like it, or press ⌘N to create a playlist."
                : "Press ⌘⇧P on any video to add it to this playlist."
              : "Try clearing your search filter."
          }
          actions={
            <ActionPanel>
              <Action.Push
                title="New Playlist"
                icon={Icon.Plus}
                shortcut={{ modifiers: ["cmd"], key: "n" }}
                target={<CreatePlaylistForm onCreated={handlePlaylistCreated} />}
              />
              {activePlaylist && (
                <>
                  {activePlaylist.sourcePlaylistUrl && (
                    <Action.OpenInBrowser
                      title="Open Playlist on YouTube"
                      url={activePlaylist.sourcePlaylistUrl}
                      shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
                    />
                  )}
                  <Action.Push
                    title="Rename Playlist"
                    icon={Icon.Pencil}
                    shortcut={{ modifiers: ["cmd"], key: "e" }}
                    target={<RenamePlaylistForm playlist={activePlaylist} onRenamed={setPlaylists} />}
                  />
                  <Action
                    title="Delete Playlist"
                    icon={Icon.Trash}
                    style={Action.Style.Destructive}
                    shortcut={{ modifiers: ["cmd", "shift"], key: "backspace" }}
                    onAction={handleDeleteCurrentPlaylist}
                  />
                </>
              )}
            </ActionPanel>
          }
        />
      ) : (
        displayedVideos.map((video) => {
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
                <>
                  <Action
                    title={`Play All (${displayedVideos.length}) in IINA`}
                    icon={Icon.PlayFilled}
                    shortcut={{ modifiers: ["cmd", "shift"], key: "enter" }}
                    onAction={handlePlayAllInIINA}
                  />
                  <Action
                    title={`Remove from ${currentFolderName}`}
                    icon={Icon.Trash}
                    style={Action.Style.Destructive}
                    shortcut={{ modifiers: ["ctrl"], key: "x" }}
                    onAction={() => handleRemoveFromCurrentFolder(video.id)}
                  />
                  <Action.Push
                    title="New Playlist"
                    icon={Icon.Plus}
                    shortcut={{ modifiers: ["cmd"], key: "n" }}
                    target={<CreatePlaylistForm onCreated={handlePlaylistCreated} />}
                  />
                  {activePlaylist && (
                    <>
                      {activePlaylist.sourcePlaylistUrl && (
                        <Action.OpenInBrowser
                          title="Open Playlist on YouTube"
                          url={activePlaylist.sourcePlaylistUrl}
                          shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
                        />
                      )}
                      <Action.Push
                        title="Rename Playlist"
                        icon={Icon.Pencil}
                        shortcut={{ modifiers: ["cmd"], key: "e" }}
                        target={<RenamePlaylistForm playlist={activePlaylist} onRenamed={setPlaylists} />}
                      />
                      <Action
                        title="Delete Playlist"
                        icon={Icon.Trash}
                        style={Action.Style.Destructive}
                        shortcut={{ modifiers: ["cmd", "shift"], key: "backspace" }}
                        onAction={handleDeleteCurrentPlaylist}
                      />
                    </>
                  )}
                </>
              }
            />
          );
        })
      )}
    </Grid>
  );
}
