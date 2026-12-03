import { Action, Grid, Icon, Toast, getPreferenceValues, showToast } from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PlaylistGridItem } from "./PlaylistGridItem";
import { Preferences, SortOrder, Video, YouTubePlaylist } from "./types";
import { useVideoLibrary } from "./useVideoLibrary";
import { VideoGridItem } from "./VideoGridItem";
import { extractPlaylistIdFromUrl, isYouTubeUrl, searchYouTube } from "./ytdlp";

function extractVideoIdFromUrl(rawUrl: string): string {
  const match = rawUrl.match(/(?:v=|\/shorts\/|\/live\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : "direct-url";
}

export default function SearchVideosCommand() {
  const prefs = getPreferenceValues<Preferences>();
  const columns = parseInt(prefs.gridColumns || "5", 10);

  const [searchText, setSearchText] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("relevance");
  const [videoResults, setVideoResults] = useState<Video[]>([]);
  const [playlistResults, setPlaylistResults] = useState<YouTubePlaylist[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const {
    recentVideos,
    likedVideos,
    setLikedVideos,
    subscribedChannels,
    setSubscribedChannels,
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
    handleSaveYouTubePlaylist,
    handleRemoveRecent,
    handleClearRecents,
  } = useVideoLibrary();

  const savedPlaylistsBySourceId = useMemo(() => {
    const map = new Map<string, (typeof playlists)[number]>();
    for (const pl of playlists) {
      if (pl.sourcePlaylistId) {
        map.set(pl.sourcePlaylistId, pl);
      }
    }
    return map;
  }, [playlists]);

  const handleChannelResolved = useCallback((videoId: string, channelId: string) => {
    setVideoResults((prev) => prev.map((v) => (v.id === videoId ? { ...v, channelId } : v)));
  }, []);

  // Run debounced yt-dlp search when query or sort/filter order changes
  useEffect(() => {
    const query = searchText.trim();
    if (!query) {
      setVideoResults([]);
      setPlaylistResults([]);
      setIsLoading(false);
      return;
    }

    const isDirectVideo = isYouTubeUrl(query);
    const directPlaylistId = extractPlaylistIdFromUrl(query);

    if (isDirectVideo || directPlaylistId) {
      const normalizedUrl = query.startsWith("http") ? query : `https://${query}`;
      if (isDirectVideo) {
        const id = extractVideoIdFromUrl(normalizedUrl);
        setVideoResults([
          {
            id,
            title: normalizedUrl,
            url: normalizedUrl,
            channel: "Direct YouTube Link",
            thumbnail: id !== "direct-url" ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "",
          },
        ]);
      } else {
        setVideoResults([]);
      }

      if (directPlaylistId) {
        setPlaylistResults([
          {
            id: directPlaylistId,
            title: normalizedUrl,
            url: `https://www.youtube.com/playlist?list=${directPlaylistId}`,
            channel: "Direct YouTube Playlist",
            thumbnail: "",
          },
        ]);
      } else {
        setPlaylistResults([]);
      }

      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setIsLoading(true);
      searchYouTube(query, sortOrder, controller.signal)
        .then(({ videos, playlists: foundPlaylists }) => {
          setVideoResults(videos);
          setPlaylistResults(foundPlaylists);
          setIsLoading(false);
        })
        .catch((error: Error) => {
          if (error.name !== "AbortError") {
            setIsLoading(false);
            showToast({
              style: Toast.Style.Failure,
              title: "Search failed",
              message: error.message,
            });
          }
        });
    }, 500);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchText, sortOrder]);

  const isQueryEmpty = searchText.trim() === "";
  const isShowingRecents = isQueryEmpty && prefs.showRecentVideos && recentVideos.length > 0;
  const displayedVideos = isQueryEmpty ? (prefs.showRecentVideos ? recentVideos : []) : videoResults;
  const displayedPlaylists = isQueryEmpty
    ? []
    : sortOrder === "playlists"
      ? playlistResults
      : playlistResults.slice(0, columns);

  const hasAnyResults = displayedVideos.length > 0 || displayedPlaylists.length > 0;

  return (
    <Grid
      columns={columns}
      aspectRatio="16/9"
      fit={Grid.Fit.Fill}
      isLoading={isLoading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Search YouTube videos & playlists or paste URL..."
      searchBarAccessory={
        <Grid.Dropdown
          tooltip="Sort & Filter Results"
          value={sortOrder}
          onChange={(newValue) => setSortOrder(newValue as SortOrder)}
        >
          <Grid.Dropdown.Item title="Relevance" value="relevance" icon={Icon.MagnifyingGlass} />
          <Grid.Dropdown.Item title="Upload Date" value="date" icon={Icon.Calendar} />
          <Grid.Dropdown.Item title="View Count" value="views" icon={Icon.Eye} />
          <Grid.Dropdown.Item title="Playlists Only" value="playlists" icon={Icon.List} />
        </Grid.Dropdown>
      }
    >
      {!hasAnyResults && !isLoading ? (
        <Grid.EmptyView
          icon={sortOrder === "playlists" ? Icon.List : Icon.Video}
          title={isQueryEmpty ? "Search YouTube" : "No Results Found"}
          description={
            isQueryEmpty
              ? "Type a query above or paste a YouTube video/playlist link to play in IINA."
              : "Try a different search query or filter."
          }
        />
      ) : (
        <>
          {displayedPlaylists.length > 0 && (
            <Grid.Section title="Recommended Playlists">
              {displayedPlaylists.map((playlist) => (
                <PlaylistGridItem
                  key={`pl-${playlist.id}`}
                  playlist={playlist}
                  savedPlaylist={savedPlaylistsBySourceId.get(playlist.id)}
                  likedVideos={likedVideos}
                  subscribedChannels={subscribedChannels}
                  playlists={playlists}
                  onLikedChange={setLikedVideos}
                  onSubscribedChange={setSubscribedChannels}
                  onPlaylistsChange={setPlaylists}
                  onSavePlaylist={handleSaveYouTubePlaylist}
                />
              ))}
            </Grid.Section>
          )}

          {displayedVideos.length > 0 && (
            <Grid.Section title={isShowingRecents ? "Recent Videos" : "Videos"}>
              {displayedVideos.map((video) => (
                <VideoGridItem
                  key={video.id}
                  video={video}
                  isLiked={likedIds.has(video.id)}
                  isSubscribed={isChannelSubscribed(video)}
                  playlists={playlists}
                  onPlayInIINA={handlePlayInIINA}
                  onOpenInBrowser={handleOpenInBrowser}
                  onToggleLike={handleToggleLike}
                  onToggleSubscribe={(v) => handleToggleSubscribe(v, handleChannelResolved)}
                  onAddToPlaylist={handleAddToPlaylist}
                  onPlaylistCreated={handlePlaylistCreated}
                  extraActions={
                    isShowingRecents ? (
                      <>
                        <Action
                          title="Remove from Recent Videos"
                          icon={Icon.Trash}
                          style={Action.Style.Destructive}
                          shortcut={{ modifiers: ["ctrl"], key: "x" }}
                          onAction={() => handleRemoveRecent(video.id)}
                        />
                        <Action
                          title="Clear All Recent Videos"
                          icon={Icon.Trash}
                          style={Action.Style.Destructive}
                          onAction={handleClearRecents}
                        />
                      </>
                    ) : undefined
                  }
                />
              ))}
            </Grid.Section>
          )}
        </>
      )}
    </Grid>
  );
}
