import { Action, Color, Icon, Image, List } from "@raycast/api";
import { PlaylistActionPanel, PlaylistItemCommonProps } from "./PlaylistActions";

interface PlaylistListItemProps extends PlaylistItemCommonProps {
  isShowingDetail: boolean;
  onToggleDetail: () => void;
  extraViewActions?: React.ReactNode;
}

export function PlaylistListItem({
  isShowingDetail,
  onToggleDetail,
  extraViewActions,
  ...props
}: PlaylistListItemProps) {
  const { playlist, savedPlaylist } = props;

  const accessories: List.Item.Accessory[] = [
    { icon: Icon.Person, text: playlist.channel, tooltip: `Channel: ${playlist.channel}` },
  ];

  if (playlist.videoCount !== undefined) {
    accessories.push({
      tag: `${playlist.videoCount} videos`,
      tooltip: `${playlist.videoCount} videos in playlist`,
    });
  }

  if (savedPlaylist) {
    accessories.push({
      icon: { source: Icon.CheckCircle, tintColor: Color.Green },
      tooltip: "Saved in My Library",
    });
  }

  const detailMarkdown = [
    playlist.thumbnail ? `![Thumbnail](${playlist.thumbnail})` : "",
    `### ${playlist.title}`,
    "YouTube Playlist",
  ]
    .filter(Boolean)
    .join("\n\n");

  return (
    <List.Item
      id={`pl-${playlist.id}`}
      icon={{
        source: playlist.thumbnail || Icon.List,
        mask: Image.Mask.RoundedRectangle,
      }}
      title={{ value: playlist.title, tooltip: playlist.title }}
      subtitle={isShowingDetail ? playlist.channel : "Playlist"}
      accessories={isShowingDetail ? undefined : accessories}
      detail={
        isShowingDetail ? (
          <List.Item.Detail
            markdown={detailMarkdown}
            metadata={
              <List.Item.Detail.Metadata>
                <List.Item.Detail.Metadata.Label title="Channel" text={playlist.channel} icon={Icon.Person} />
                {playlist.videoCount !== undefined && (
                  <List.Item.Detail.Metadata.Label title="Videos" text={`${playlist.videoCount}`} icon={Icon.List} />
                )}
                {savedPlaylist && (
                  <List.Item.Detail.Metadata.Label title="Library" text="Saved" icon={Icon.CheckCircle} />
                )}
                <List.Item.Detail.Metadata.Separator />
                <List.Item.Detail.Metadata.Link title="YouTube" target={playlist.url} text="Open Playlist" />
              </List.Item.Detail.Metadata>
            }
          />
        ) : undefined
      }
      actions={
        <PlaylistActionPanel
          {...props}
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
