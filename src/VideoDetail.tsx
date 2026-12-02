import { Action, ActionPanel, Detail, Icon } from "@raycast/api";
import { useEffect, useState } from "react";
import { Video, VideoDetails } from "./types";
import { fetchVideoDetails, formatCompactNumber, formatUploadDate } from "./ytdlp";

interface VideoDetailProps {
  video: Video;
  onPlayInIINA: (video: Video) => Promise<void>;
}

export function VideoDetail({ video, onPlayInIINA }: VideoDetailProps) {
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

  const viewCount = details?.viewCount ?? video.viewCount;
  const duration = details?.durationString ?? video.durationString;
  const uploadDate = formatUploadDate(details?.uploadDate);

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
          <Action title="Play in IINA" icon={Icon.Play} onAction={() => onPlayInIINA(video)} />
          <Action.OpenInBrowser title="Open in Browser" url={video.url} shortcut={{ modifiers: ["cmd"], key: "o" }} />
          {details?.channelUrl && (
            <Action.OpenInBrowser
              title="Open Channel in Browser"
              url={details.channelUrl}
              shortcut={{ modifiers: ["cmd", "shift"], key: "c" }}
            />
          )}
          <Action.CopyToClipboard
            title="Copy Video URL"
            content={video.url}
            shortcut={{ modifiers: ["cmd"], key: "c" }}
          />
        </ActionPanel>
      }
    />
  );
}