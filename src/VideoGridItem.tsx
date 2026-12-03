import {
  Action,
  ActionPanel,
  Form,
  Grid,
  Icon,
  Toast,
  getPreferenceValues,
  openExtensionPreferences,
  showToast,
  useNavigation,
} from "@raycast/api";
import { useState } from "react";
import { createPlaylist } from "./storage";
import { Playlist, Preferences, Video } from "./types";
import { VideoDetail } from "./VideoDetail";
import { formatCompactNumber, formatRelativeTime } from "./ytdlp";

interface CreatePlaylistFormProps {
  initialVideo?: Video;
  onCreated: (playlist: Playlist) => void;
}

export function CreatePlaylistForm({ initialVideo, onCreated }: CreatePlaylistFormProps) {
  const { pop } = useNavigation();
  const [nameError, setNameError] = useState<string | undefined>();

  async function handleSubmit(values: { name: string }) {
    const trimmed = values.name?.trim();
    if (!trimmed) {
      setNameError("Playlist name cannot be empty");
      return;
    }

    const created = await createPlaylist(trimmed, initialVideo);
    onCreated(created);
    await showToast({
      style: Toast.Style.Success,
      title: `Created "${created.name}"`,
      message: initialVideo ? `Added "${initialVideo.title}"` : undefined,
    });
    pop();
  }

  return (
    <Form
      navigationTitle="New Playlist"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Playlist" icon={Icon.Folder} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="name"
        title="Playlist Name"
        placeholder="e.g., Watch Later, System Design, Music"
        error={nameError}
        onChange={() => {
          if (nameError) setNameError(undefined);
        }}
      />
      {initialVideo && <Form.Description title="Initial Video" text={initialVideo.title} />}
    </Form>
  );
}

interface VideoGridItemProps {
  video: Video;
  isLiked: boolean;
  isSubscribed: boolean;
  playlists: Playlist[];
  onPlayInIINA: (video: Video) => Promise<void>;
  onOpenInBrowser: (video: Video) => Promise<void>;
  onToggleLike: (video: Video) => Promise<void>;
  onToggleSubscribe: (video: Video) => Promise<void>;
  onAddToPlaylist: (playlistId: string, video: Video) => Promise<void>;
  onPlaylistCreated: (playlist: Playlist) => void;
  extraActions?: React.ReactNode;
  extraActionsTitle?: string;
}

export function VideoGridItem({
  video,
  isLiked,
  isSubscribed,
  playlists,
  onPlayInIINA,
  onOpenInBrowser,
  onToggleLike,
  onToggleSubscribe,
  onAddToPlaylist,
  onPlaylistCreated,
  extraActions,
  extraActionsTitle,
}: VideoGridItemProps) {
  const prefs = getPreferenceValues<Preferences>();
  const { push } = useNavigation();

  const openCreatePlaylist = (targetVideo: Video) => {
    push(<CreatePlaylistForm initialVideo={targetVideo} onCreated={onPlaylistCreated} />);
  };

  const playIINAAction = (
    <Action key="iina" title="Play in IINA" icon={Icon.Play} onAction={() => onPlayInIINA(video)} />
  );

  const detailsAction = (
    <Action.Push
      key="details"
      title="Show Details"
      icon={Icon.Sidebar}
      target={
        <VideoDetail
          video={video}
          isLiked={isLiked}
          isSubscribed={isSubscribed}
          playlists={playlists}
          onPlayInIINA={onPlayInIINA}
          onToggleLike={onToggleLike}
          onToggleSubscribe={onToggleSubscribe}
          onAddToPlaylist={onAddToPlaylist}
          onOpenCreatePlaylist={openCreatePlaylist}
        />
      }
    />
  );

  const browserAction = (
    <Action
      key="browser"
      title="Open in Browser"
      icon={Icon.Globe}
      shortcut={{ modifiers: ["cmd"], key: "o" }}
      onAction={() => onOpenInBrowser(video)}
    />
  );

  let primaryActions: React.ReactNode[];
  if (prefs.primaryAction === "browser") {
    primaryActions = [browserAction, detailsAction, playIINAAction];
  } else if (prefs.primaryAction === "details") {
    primaryActions = [detailsAction, playIINAAction, browserAction];
  } else {
    primaryActions = [playIINAAction, detailsAction, browserAction];
  }

  const metaParts = [
    video.publishedAt ? formatRelativeTime(video.publishedAt) : "",
    video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : "",
    video.durationString || "",
    video.channel,
    isLiked ? "♥" : "",
  ].filter(Boolean);

  return (
    <Grid.Item
      content={video.thumbnail || Icon.Video}
      title={video.title}
      subtitle={metaParts.join(" • ")}
      actions={
        <ActionPanel>
          <ActionPanel.Section>{primaryActions}</ActionPanel.Section>

          <ActionPanel.Section title="Library & Subscriptions">
            <Action
              title={isLiked ? "Unlike Video" : "Like Video"}
              icon={isLiked ? Icon.HeartDisabled : Icon.Heart}
              shortcut={{ modifiers: ["cmd"], key: "l" }}
              onAction={() => onToggleLike(video)}
            />
            <ActionPanel.Submenu
              title="Add to Playlist"
              icon={Icon.Folder}
              shortcut={{ modifiers: ["cmd", "shift"], key: "p" }}
            >
              {playlists.map((pl) => {
                const alreadyIn = pl.videos.some((v) => v.id === video.id);
                return (
                  <Action
                    key={pl.id}
                    title={alreadyIn ? `${pl.name} ✓` : pl.name}
                    icon={alreadyIn ? Icon.CheckCircle : Icon.Folder}
                    onAction={() => onAddToPlaylist(pl.id, video)}
                  />
                );
              })}
              <Action title="New Playlist..." icon={Icon.Plus} onAction={() => openCreatePlaylist(video)} />
            </ActionPanel.Submenu>
            <Action
              title={isSubscribed ? `Unsubscribe from ${video.channel}` : `Subscribe to ${video.channel}`}
              icon={isSubscribed ? Icon.RemovePerson : Icon.AddPerson}
              shortcut={{ modifiers: ["cmd", "shift"], key: "s" }}
              onAction={() => onToggleSubscribe(video)}
            />
          </ActionPanel.Section>

          {extraActions && <ActionPanel.Section title={extraActionsTitle}>{extraActions}</ActionPanel.Section>}

          <ActionPanel.Section>
            <Action.CopyToClipboard
              title="Copy Video URL"
              content={video.url}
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
