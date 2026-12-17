import {
  Action,
  ActionPanel,
  Alert,
  Form,
  Grid,
  Icon,
  Keyboard,
  Toast,
  confirmAlert,
  getPreferenceValues,
  openExtensionPreferences,
  showToast,
  useNavigation,
} from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  deletePlaylist,
  getLikedVideos,
  getPlaylists,
  getSubscribedChannels,
  removeLikedVideo,
  removeVideoFromPlaylist,
  renamePlaylist,
} from "./storage";
import { Playlist, Preferences, SubscribedChannel, Video } from "./types";
import { useVideoLibrary } from "./useVideoLibrary";
import { CreatePlaylistForm, VideoGridItem } from "./VideoGridItem";
import { playPlaylistInIINA } from "./ytdlp";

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

interface LibraryPlaylistDetailViewProps {
  folderId: string;
  initialLikedVideos: Video[];
  initialPlaylists: Playlist[];
  initialSubscribedChannels: SubscribedChannel[];
  onLikedVideosChange: (videos: Video[]) => void;
  onPlaylistsChange: (playlists: Playlist[]) => void;
  onSubscribedChannelsChange: (channels: SubscribedChannel[]) => void;
}

function LibraryPlaylistDetailView({
  folderId,
  initialLikedVideos,
  initialPlaylists,
  initialSubscribedChannels,
  onLikedVideosChange,
  onPlaylistsChange,
  onSubscribedChannelsChange,
}: LibraryPlaylistDetailViewProps) {
  const prefs = getPreferenceValues<Preferences>();
  const columns = parseInt(prefs.gridColumns || "5", 10);
  const { pop } = useNavigation();
  const [searchText, setSearchText] = useState("");

  const {
    likedVideos,
    setLikedVideos,
    playlists,
    setPlaylists,
    likedIds,
    isChannelSubscribed,
    handlePlayInIINA,
    handleOpenInBrowser,
    handleToggleLike,
    handleToggleSubscribe,
    handleAddToPlaylist,
    handlePlaylistCreated,
  } = useVideoLibrary({
    initialLikedVideos,
    initialSubscribedChannels,
    initialPlaylists,
    onLikedChange: onLikedVideosChange,
    onSubscribedChange: onSubscribedChannelsChange,
    onPlaylistsChange,
  });

  const isLikedFolder = folderId === LIKED_FOLDER_ID;
  const activePlaylist = useMemo(
    () => (isLikedFolder ? undefined : playlists.find((p) => p.id === folderId)),
    [isLikedFolder, playlists, folderId],
  );

  const currentFolderName = isLikedFolder ? "Liked Videos" : activePlaylist?.name || "Playlist";
  const rawFolderVideos = useMemo(
    () => (isLikedFolder ? likedVideos : activePlaylist?.videos || []),
    [isLikedFolder, likedVideos, activePlaylist],
  );

  const displayedVideos = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rawFolderVideos;
    return rawFolderVideos.filter((v) => v.title.toLowerCase().includes(q) || v.channel.toLowerCase().includes(q));
  }, [rawFolderVideos, searchText]);

  const handlePlayAllInIINA = useCallback(async () => {
    if (displayedVideos.length === 0) return;
    await showToast({
      style: Toast.Style.Animated,
      title: `Queuing ${displayedVideos.length} video${displayedVideos.length === 1 ? "" : "s"} in IINA...`,
    });
    await playPlaylistInIINA(displayedVideos, currentFolderName);
  }, [displayedVideos, currentFolderName]);

  const handleRemoveFromCurrentFolder = useCallback(
    async (videoId: string) => {
      if (isLikedFolder) {
        const updated = await removeLikedVideo(videoId);
        setLikedVideos(updated);
        onLikedVideosChange(updated);
        await showToast({ style: Toast.Style.Success, title: "Removed from Liked Videos" });
      } else if (activePlaylist) {
        const updated = await removeVideoFromPlaylist(activePlaylist.id, videoId);
        setPlaylists(updated);
        onPlaylistsChange(updated);
        await showToast({ style: Toast.Style.Success, title: `Removed from "${activePlaylist.name}"` });
      }
    },
    [isLikedFolder, activePlaylist, setLikedVideos, onLikedVideosChange, setPlaylists, onPlaylistsChange],
  );

  const handleRenamed = useCallback(
    (updated: Playlist[]) => {
      setPlaylists(updated);
      onPlaylistsChange(updated);
    },
    [setPlaylists, onPlaylistsChange],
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
    onPlaylistsChange(updated);
    await showToast({
      style: Toast.Style.Success,
      title: `Deleted "${activePlaylist.name}"`,
    });
    pop();
  }, [activePlaylist, setPlaylists, onPlaylistsChange, pop]);

  const playlistManagementActions = (
    <>
      <Action.Push
        title="New Playlist"
        icon={Icon.Plus}
        shortcut={Keyboard.Shortcut.Common.New}
        target={<CreatePlaylistForm onCreated={handlePlaylistCreated} />}
      />
      {activePlaylist && (
        <>
          {activePlaylist.sourcePlaylistUrl && (
            <Action.OpenInBrowser
              title="Open Playlist on YouTube"
              url={activePlaylist.sourcePlaylistUrl}
              shortcut={Keyboard.Shortcut.Common.OpenWith}
            />
          )}
          <Action.Push
            title="Rename Playlist"
            icon={Icon.Pencil}
            shortcut={Keyboard.Shortcut.Common.Edit}
            target={<RenamePlaylistForm playlist={activePlaylist} onRenamed={handleRenamed} />}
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
  );

  return (
    <Grid
      columns={columns}
      aspectRatio="16/9"
      fit={Grid.Fit.Fill}
      navigationTitle={`${currentFolderName} (${rawFolderVideos.length})`}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder={`Filter ${currentFolderName}...`}
    >
      {displayedVideos.length === 0 ? (
        <Grid.EmptyView
          icon={isLikedFolder ? Icon.Heart : Icon.Folder}
          title={rawFolderVideos.length === 0 ? `${currentFolderName} is Empty` : "No Matching Videos"}
          description={
            rawFolderVideos.length === 0
              ? isLikedFolder
                ? "Press ⌘L on any video in Search or Subscriptions to like it."
                : "Press ⌘⇧P on any video to add it to this playlist."
              : "Try clearing your search filter."
          }
          actions={<ActionPanel>{playlistManagementActions}</ActionPanel>}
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
                {playlistManagementActions}
              </>
            }
          />
        ))
      )}
    </Grid>
  );
}

export default function LibraryCommand() {
  const prefs = getPreferenceValues<Preferences>();
  const columns = parseInt(prefs.gridColumns || "5", 10);

  const [searchText, setSearchText] = useState("");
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

  const query = searchText.trim().toLowerCase();
  const showLikedCard = !query || "liked videos".includes(query);
  const displayedPlaylists = useMemo(() => {
    if (!query) return playlists;
    return playlists.filter((pl) => pl.name.toLowerCase().includes(query));
  }, [playlists, query]);

  const handlePlaylistCreated = useCallback((created: Playlist) => {
    setPlaylists((prev) => [created, ...prev]);
  }, []);

  const handlePlayCollectionInIINA = useCallback(async (videos: Video[], name: string) => {
    if (videos.length === 0) {
      await showToast({ style: Toast.Style.Failure, title: `"${name}" has no videos` });
      return;
    }
    await showToast({
      style: Toast.Style.Animated,
      title: `Queuing ${videos.length} video${videos.length === 1 ? "" : "s"} in IINA...`,
    });
    await playPlaylistInIINA(videos, name);
  }, []);

  const handleDeletePlaylist = useCallback(async (playlist: Playlist) => {
    const confirmed = await confirmAlert({
      title: `Delete "${playlist.name}"?`,
      message: "This will delete the playlist folder. Your Liked Videos and Subscriptions will not be affected.",
      primaryAction: {
        title: "Delete Playlist",
        style: Alert.ActionStyle.Destructive,
      },
    });

    if (!confirmed) return;

    const updated = await deletePlaylist(playlist.id);
    setPlaylists(updated);
    await showToast({
      style: Toast.Style.Success,
      title: `Deleted "${playlist.name}"`,
    });
  }, []);

  const hasAnyPlaylistCard = showLikedCard || displayedPlaylists.length > 0;

  return (
    <Grid
      columns={columns}
      aspectRatio="16/9"
      fit={Grid.Fit.Fill}
      isLoading={isLoading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Filter playlists..."
    >
      {!hasAnyPlaylistCard && !isLoading ? (
        <Grid.EmptyView
          icon={Icon.Folder}
          title="No Matching Playlists"
          description="Try clearing your search filter, or press ⌘N to create a new playlist."
          actions={
            <ActionPanel>
              <Action.Push
                title="New Playlist"
                icon={Icon.Plus}
                shortcut={Keyboard.Shortcut.Common.New}
                target={<CreatePlaylistForm onCreated={handlePlaylistCreated} />}
              />
              <Action
                title="Open Extension Preferences"
                icon={Icon.Gear}
                shortcut={{ modifiers: ["cmd", "shift"], key: "," }}
                onAction={openExtensionPreferences}
              />
            </ActionPanel>
          }
        />
      ) : (
        <Grid.Section title="All Playlists">
          {showLikedCard && (
            <Grid.Item
              key={LIKED_FOLDER_ID}
              content={likedVideos[0]?.thumbnail || Icon.Heart}
              title="Liked Videos"
              subtitle={`${likedVideos.length} video${likedVideos.length === 1 ? "" : "s"}`}
              accessory={{ icon: Icon.Heart, tooltip: "Liked Videos" }}
              actions={
                <ActionPanel>
                  <ActionPanel.Section>
                    <Action.Push
                      title="Open Liked Videos"
                      icon={Icon.Heart}
                      target={
                        <LibraryPlaylistDetailView
                          folderId={LIKED_FOLDER_ID}
                          initialLikedVideos={likedVideos}
                          initialPlaylists={playlists}
                          initialSubscribedChannels={subscribedChannels}
                          onLikedVideosChange={setLikedVideos}
                          onPlaylistsChange={setPlaylists}
                          onSubscribedChannelsChange={setSubscribedChannels}
                        />
                      }
                    />
                    {likedVideos.length > 0 && (
                      <Action
                        title={`Play All (${likedVideos.length}) in IINA`}
                        icon={Icon.PlayFilled}
                        shortcut={{ modifiers: ["cmd", "shift"], key: "enter" }}
                        onAction={() => handlePlayCollectionInIINA(likedVideos, "Liked Videos")}
                      />
                    )}
                    <Action.Push
                      title="New Playlist"
                      icon={Icon.Plus}
                      shortcut={Keyboard.Shortcut.Common.New}
                      target={<CreatePlaylistForm onCreated={handlePlaylistCreated} />}
                    />
                  </ActionPanel.Section>

                  <ActionPanel.Section>
                    <Action
                      title="Open Extension Preferences"
                      icon={Icon.Gear}
                      shortcut={{ modifiers: ["cmd", "shift"], key: "," }}
                      onAction={openExtensionPreferences}
                    />
                  </ActionPanel.Section>
                </ActionPanel>
              }
            />
          )}

          {displayedPlaylists.map((playlist) => {
            const countText = `${playlist.videos.length} video${playlist.videos.length === 1 ? "" : "s"}`;
            const subtitle = playlist.sourcePlaylistId ? `${countText} • YouTube` : countText;
            return (
              <Grid.Item
                key={playlist.id}
                content={playlist.videos[0]?.thumbnail || (playlist.sourcePlaylistId ? Icon.List : Icon.Folder)}
                title={playlist.name}
                subtitle={subtitle}
                accessory={{
                  icon: playlist.sourcePlaylistId ? Icon.List : Icon.Folder,
                  tooltip: playlist.sourcePlaylistId ? "Saved YouTube Playlist" : "Custom Playlist",
                }}
                actions={
                  <ActionPanel>
                    <ActionPanel.Section>
                      <Action.Push
                        title="Open Playlist"
                        icon={Icon.Folder}
                        target={
                          <LibraryPlaylistDetailView
                            folderId={playlist.id}
                            initialLikedVideos={likedVideos}
                            initialPlaylists={playlists}
                            initialSubscribedChannels={subscribedChannels}
                            onLikedVideosChange={setLikedVideos}
                            onPlaylistsChange={setPlaylists}
                            onSubscribedChannelsChange={setSubscribedChannels}
                          />
                        }
                      />
                      {playlist.videos.length > 0 && (
                        <Action
                          title={`Play All (${playlist.videos.length}) in IINA`}
                          icon={Icon.PlayFilled}
                          shortcut={{ modifiers: ["cmd", "shift"], key: "enter" }}
                          onAction={() => handlePlayCollectionInIINA(playlist.videos, playlist.name)}
                        />
                      )}
                      {playlist.sourcePlaylistUrl && (
                        <Action.OpenInBrowser
                          title="Open Playlist on YouTube"
                          url={playlist.sourcePlaylistUrl}
                          shortcut={Keyboard.Shortcut.Common.OpenWith}
                        />
                      )}
                      <Action.Push
                        title="New Playlist"
                        icon={Icon.Plus}
                        shortcut={Keyboard.Shortcut.Common.New}
                        target={<CreatePlaylistForm onCreated={handlePlaylistCreated} />}
                      />
                    </ActionPanel.Section>

                    <ActionPanel.Section>
                      <Action.Push
                        title="Rename Playlist"
                        icon={Icon.Pencil}
                        shortcut={Keyboard.Shortcut.Common.Edit}
                        target={<RenamePlaylistForm playlist={playlist} onRenamed={setPlaylists} />}
                      />
                      <Action
                        title="Delete Playlist"
                        icon={Icon.Trash}
                        style={Action.Style.Destructive}
                        shortcut={{ modifiers: ["cmd", "shift"], key: "backspace" }}
                        onAction={() => handleDeletePlaylist(playlist)}
                      />
                    </ActionPanel.Section>

                    <ActionPanel.Section>
                      <Action
                        title="Open Extension Preferences"
                        icon={Icon.Gear}
                        shortcut={{ modifiers: ["cmd", "shift"], key: "," }}
                        onAction={openExtensionPreferences}
                      />
                    </ActionPanel.Section>
                  </ActionPanel>
                }
              />
            );
          })}
        </Grid.Section>
      )}
    </Grid>
  );
}
