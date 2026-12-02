import { Action, ActionPanel, Detail, Icon } from "@raycast/api";
import { useEffect, useState } from "react";
import { Playlist, Video, VideoDetails } from "./types";
import { fetchVideoDetails, formatCompactNumber, formatUploadDate } from "./ytdlp";

interface VideoDetailProps {
  video: Video;
  isLiked: boolean;
  isSubscribed: boolean;
  playlists: Playlist[];
  onPlayInIINA: (video: Video) => Promise<void>;
  onToggleLike: (video: Video) => Promise<void>;
  onToggleSubscribe: (video: Video) => Promise<void>;
  onAddToPlaylist: (playlistId: string, video: Video) => Promise<void>;
  onOpenCreatePlaylist: (video: Video) => void;
}

export function VideoDetail({
  video,
  isLiked,
  isSubscribed,
  playlists,
  onPlayInIINA,
  onToggleLike,
  onToggleSubscribe,
  onAddToPlaylist,
  onOpenCreatePlaylist,
}: VideoDetailProps) {
  const [details, setDetails] = useState<VideoDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);

    fetchVideoDetails(video.url, controller.signal)
      .then((data) => {
        setDetails(data);
        setIsLoading(false);
      })
      .catch((error) => {
        if (error?.name !== "AbortError") {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [video.url]);

  // Merge any resolved channelId/channelUrl from full metadata so subscribing is instant
  const enrichedVideo: Video = {
    ...video,
    channelId: details?.channelId || video.channelId,
    channelUrl: details?.channelUrl || video.channelUrl,
  };

  const viewCount = details?.viewCount ?? video.viewCount;
  const duration = details?.durationString ?? video.durationString;
  const uploadDate = formatUploadDate(details?.uploadDate);
  const channelUrl = enrichedVideo.channelUrl;

  const markdown = [
    `# ${video.title}`,
    `![Thumbnail](${video.thumbnail})`,
    "---",
    isLoading ? "*Loading description...*" : details?.description || "*No description available.*",
  ].join("\n\n");

  return (
    <Detail
      isLoading={isLoading}
      navigationTitle={video.title}
      markdown={markdown}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label title="Channel" text={video.channel} icon={Icon.Person} />
          {viewCount !== undefined && (
            <Detail.Metadata.Label title="Views" text={formatCompactNumber(viewCount)} icon={Icon.Eye} />
          )}
          {details?.likeCount !== undefined && (
            <Detail.Metadata.Label title="Likes" text={formatCompactNumber(details.likeCount)} icon={Icon.Heart} />
          )}
          {duration && <Detail.Metadata.Label title="Duration" text={duration} icon={Icon.Clock} />}
          {uploadDate && <Detail.Metadata.Label title="Uploaded" text={uploadDate} icon={Icon.Calendar} />}
          <Detail.Metadata.Separator />
          <Detail.Metadata.Link title="YouTube" target={video.url} text="Watch on Web" />
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <ActionPanel.Section>
            <Action title="Play in IINA" icon={Icon.Play} onAction={() => onPlayInIINA(enrichedVideo)} />
            <Action.OpenInBrowser
              title="Open in Browser"
              url={video.url}
              shortcut={{ modifiers: ["cmd"], key: "o" }}
            />
          </ActionPanel.Section>

          <ActionPanel.Section title="Library & Subscriptions">
            <Action
              title={isLiked ? "Unlike Video" : "Like Video"}
              icon={isLiked ? Icon.HeartDisabled : Icon.Heart}
              shortcut={{ modifiers: ["cmd"], key: "l" }}
              onAction={() => onToggleLike(enrichedVideo)}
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
                    onAction={() => onAddToPlaylist(pl.id, enrichedVideo)}
                  />
                );
              })}
              <Action
                title="New Playlist..."
                icon={Icon.Plus}
                onAction={() => onOpenCreatePlaylist(enrichedVideo)}
              />
            </ActionPanel.Submenu>
            <Action
              title={isSubscribed ? `Unsubscribe from ${video.channel}` : `Subscribe to ${video.channel}`}
              icon={isSubscribed ? Icon.RemovePerson : Icon.AddPerson}
              shortcut={{ modifiers: ["cmd", "shift"], key: "s" }}
              onAction={() => onToggleSubscribe(enrichedVideo)}
            />
          </ActionPanel.Section>

          <ActionPanel.Section>
            {channelUrl && (
              <Action.OpenInBrowser
                title="Open Channel in Browser"
                url={channelUrl}
                shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
              />
            )}
            <Action.CopyToClipboard
              title="Copy Video URL"
              content={video.url}
              shortcut={{ modifiers: ["cmd"], key: "c" }}
            />
          </ActionPanel.Section>
        </ActionPanel>
      }
    />
  );
}