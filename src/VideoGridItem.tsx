import { Grid, Icon } from "@raycast/api";
import { CreatePlaylistForm, VideoActionPanel, VideoItemCommonProps } from "./VideoActions";
import { formatCompactNumber, formatRelativeTime } from "./ytdlp";

export { CreatePlaylistForm };

interface VideoGridItemProps extends VideoItemCommonProps {
  viewActions?: React.ReactNode;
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
  viewActions,
}: VideoGridItemProps) {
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
        <VideoActionPanel
          video={video}
          isLiked={isLiked}
          isSubscribed={isSubscribed}
          playlists={playlists}
          onPlayInIINA={onPlayInIINA}
          onOpenInBrowser={onOpenInBrowser}
          onToggleLike={onToggleLike}
          onToggleSubscribe={onToggleSubscribe}
          onAddToPlaylist={onAddToPlaylist}
          onPlaylistCreated={onPlaylistCreated}
          extraActions={extraActions}
          extraActionsTitle={extraActionsTitle}
          viewActions={viewActions}
        />
      }
    />
  );
}
