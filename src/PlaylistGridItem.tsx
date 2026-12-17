import { Grid, Icon } from "@raycast/api";
import { PlaylistActionPanel, PlaylistItemCommonProps } from "./PlaylistActions";

interface PlaylistGridItemProps extends PlaylistItemCommonProps {
  viewActions?: React.ReactNode;
}

export function PlaylistGridItem({ viewActions, ...props }: PlaylistGridItemProps) {
  const { playlist, savedPlaylist } = props;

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
      actions={<PlaylistActionPanel {...props} viewActions={viewActions} />}
    />
  );
}
