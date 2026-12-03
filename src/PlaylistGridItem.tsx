import { Action, ActionPanel, Grid, Icon, Keyboard, Toast, openExtensionPreferences, showToast } from "@raycast/api";
import { Playlist, SubscribedChannel, Video, YouTubePlaylist } from "./types";
import { YouTubePlaylistView } from "./YouTubePlaylistView";
import { fetchPlaylistVideos, playPlaylistInIINA } from "./ytdlp";

interface PlaylistGridItemProps {
  playlist: YouTubePlaylist;
  savedPlaylist?: Playlist;
  likedVideos: Video[];
  subscribedChannels: SubscribedChannel[];
  playlists: Playlist[];
  onLikedChange: (videos: Video[]) => void;
  onSubscribedChange: (channels: SubscribedChannel[]) => void;
  onPlaylistsChange: (playlists: Playlist[]) => void;
  onSavePlaylist: (
    name: string,
    videos: Video[],
    sourcePlaylistId?: string,
    sourcePlaylistUrl?: string,
  ) => Promise<{ updated: boolean; playlist: Playlist; playlists: Playlist[] }>;
}

export function PlaylistGridItem({
  playlist,
  savedPlaylist,
  likedVideos,
  subscribedChannels,
  playlists,
  onLikedChange,
  onSubscribedChange,
  onPlaylistsChange,
  onSavePlaylist,
}: PlaylistGridItemProps) {
  const handleOpenEntirePlaylistInIINA = async () => {
    const toast = await showToast({
      style: Toast.Style.Animated,
      title: `Loading "${playlist.title}"...`,
    });

    try {
      const { playlist: loaded, videos } = await fetchPlaylistVideos(playlist.url);
      if (videos.length === 0) {
        toast.style = Toast.Style.Failure;
        toast.title = "Playlist has no playable videos";
        return;
      }

      toast.title = `Queuing ${videos.length} video${videos.length === 1 ? "" : "s"} in IINA...`;
      await playPlaylistInIINA(videos, loaded.title || playlist.title);
      toast.style = Toast.Style.Success;
      toast.title = `Opened "${loaded.title || playlist.title}" in IINA`;
    } catch (error) {
      toast.style = Toast.Style.Failure;
      toast.title = "Failed to open playlist in IINA";
      toast.message = error instanceof Error ? error.message : "Unknown error";
    }
  };

  const handleSave = async () => {
    const toast = await showToast({
      style: Toast.Style.Animated,
      title: `Saving "${playlist.title}"...`,
    });

    try {
      const { playlist: loaded, videos } = await fetchPlaylistVideos(playlist.url);
      if (videos.length === 0) {
        toast.style = Toast.Style.Failure;
        toast.title = "Playlist has no playable videos to save";
        return;
      }

      const { updated, playlist: saved } = await onSavePlaylist(
        loaded.title || playlist.title,
        videos,
        loaded.id || playlist.id,
        loaded.url || playlist.url,
      );

      toast.style = Toast.Style.Success;
      toast.title = updated ? `Updated "${saved.name}" in Library` : `Saved "${saved.name}" to Library`;
      toast.message = `${saved.videos.length} video${saved.videos.length === 1 ? "" : "s"}`;
    } catch (error) {
      toast.style = Toast.Style.Failure;
      toast.title = "Failed to save playlist";
      toast.message = error instanceof Error ? error.message : "Unknown error";
    }
  };

  const subtitleParts = [
    "Playlist",
    playlist.channel,
    playlist.videoCount !== undefined ? `${playlist.videoCount} videos` : "",
    savedPlaylist ? "Saved ✓" : "",
  ].filter(Boolean);

  return (
    <Grid.Item
      content={playlist.thumbnail || Icon.List}
      title={playlist.title}
      subtitle={subtitleParts.join(" • ")}
      accessory={{
        icon: savedPlaylist ? Icon.CheckCircle : Icon.List,
        tooltip: savedPlaylist ? "Saved in My Library" : "YouTube Playlist",
      }}
      actions={
        <ActionPanel>
          <ActionPanel.Section>
            <Action.Push
              title="Open Playlist"
              icon={Icon.List}
              target={
                <YouTubePlaylistView
                  playlist={playlist}
                  initialLikedVideos={likedVideos}
                  initialSubscribedChannels={subscribedChannels}
                  initialPlaylists={playlists}
                  onLikedChange={onLikedChange}
                  onSubscribedChange={onSubscribedChange}
                  onPlaylistsChange={onPlaylistsChange}
                />
              }
            />
            <Action
              title="Open Entire Playlist in IINA"
              icon={Icon.PlayFilled}
              shortcut={{ modifiers: ["cmd", "shift"], key: "enter" }}
              onAction={handleOpenEntirePlaylistInIINA}
            />
            <Action
              title={savedPlaylist ? "Update Saved Playlist ✓" : "Save Playlist to Library"}
              icon={savedPlaylist ? Icon.CheckCircle : Icon.Bookmark}
              shortcut={Keyboard.Shortcut.Common.Save}
              onAction={handleSave}
            />
            <Action.OpenInBrowser
              title="Open Playlist in Browser"
              url={playlist.url}
              shortcut={Keyboard.Shortcut.Common.Open}
            />
          </ActionPanel.Section>

          <ActionPanel.Section>
            <Action.CopyToClipboard
              title="Copy Playlist URL"
              content={playlist.url}
              shortcut={{ modifiers: ["cmd"], key: "c" }}
            />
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
}
