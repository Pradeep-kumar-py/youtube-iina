import { Action, Color, Icon, Image, List } from "@raycast/api";
import { VideoActionPanel, VideoItemCommonProps } from "./VideoActions";
import { formatCompactNumber, formatRelativeTime } from "./ytdlp";

interface VideoListItemProps extends VideoItemCommonProps {
  isShowingDetail: boolean;
  onToggleDetail: () => void;
  extraViewActions?: React.ReactNode;
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatDateTooltip(isoDate?: string): string | undefined {
  if (!isoDate) return undefined;
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return undefined;
  return new Date(parsed).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function VideoListItem({
  video,
  isLiked,
  isSubscribed,
  playlists,
  isShowingDetail,
  onToggleDetail,
  extraViewActions,
  onPlayInIINA,
  onOpenInBrowser,
  onToggleLike,
  onToggleSubscribe,
  onAddToPlaylist,
  onPlaylistCreated,
  extraActions,
  extraActionsTitle,
}: VideoListItemProps) {
  const relativeDate = formatRelativeTime(video.publishedAt);
  const fullDate = formatDateTooltip(video.publishedAt);
  const viewsText = video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : undefined;
  const shortDescription = video.description ? truncateText(video.description, 85) : undefined;

  const accessories: List.Item.Accessory[] = [];
  accessories.push({
    icon: Icon.Person,
    text: truncateText(video.channel, 20),
    tooltip: `Channel: ${video.channel}`,
  });

  if (viewsText && video.viewCount !== undefined) {
    accessories.push({
      icon: Icon.Eye,
      text: viewsText,
      tooltip: `${video.viewCount.toLocaleString()} views`,
    });
  }

  if (relativeDate) {
    accessories.push({
      icon: Icon.Calendar,
      text: relativeDate,
      tooltip: fullDate ? `Uploaded around ${fullDate}` : relativeDate,
    });
  }

  if (video.durationString) {
    accessories.push({
      tag: video.durationString,
      tooltip: `Duration: ${video.durationString}`,
    });
  }

  if (isLiked) {
    accessories.push({
      icon: { source: Icon.Heart, tintColor: Color.Red },
      tooltip: "Liked Video",
    });
  }

  const detailMarkdown = [
    video.thumbnail ? `![Thumbnail](${video.thumbnail})` : "",
    `### ${video.title}`,
    video.description || "*No description available.*",
  ]
    .filter(Boolean)
    .join("\n\n");

  const detailSubtitle = [video.channel, viewsText, relativeDate].filter(Boolean).join(" • ");

  return (
    <List.Item
      id={video.id}
      icon={{
        source: video.thumbnail || Icon.Video,
        mask: Image.Mask.RoundedRectangle,
      }}
      title={{ value: video.title, tooltip: video.title }}
      subtitle={
        isShowingDetail
          ? detailSubtitle
          : shortDescription
            ? { value: shortDescription, tooltip: video.description }
            : undefined
      }
      accessories={isShowingDetail ? undefined : accessories}
      detail={
        isShowingDetail ? (
          <List.Item.Detail
            markdown={detailMarkdown}
            metadata={
              <List.Item.Detail.Metadata>
                <List.Item.Detail.Metadata.Label title="Channel" text={video.channel} icon={Icon.Person} />
                {viewsText && <List.Item.Detail.Metadata.Label title="Views" text={viewsText} icon={Icon.Eye} />}
                {relativeDate && (
                  <List.Item.Detail.Metadata.Label
                    title="Uploaded"
                    text={fullDate ? `${relativeDate} (${fullDate})` : relativeDate}
                    icon={Icon.Calendar}
                  />
                )}
                {video.durationString && (
                  <List.Item.Detail.Metadata.Label title="Duration" text={video.durationString} icon={Icon.Clock} />
                )}
                <List.Item.Detail.Metadata.Separator />
                <List.Item.Detail.Metadata.Link title="YouTube" target={video.url} text="Watch on Web" />
              </List.Item.Detail.Metadata>
            }
          />
        ) : undefined
      }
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
          viewActions={
            <>
              <Action
                title={isShowingDetail ? "Hide Preview Pane" : "Show Preview Pane"}
                icon={Icon.AppWindowSidebarRight}
                shortcut={{ modifiers: ["cmd"], key: "d" }}
                onAction={onToggleDetail}
              />
              {extraViewActions}
            </>
          }
        />
      }
    />
  );
}
