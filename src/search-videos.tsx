import { Action, ActionPanel, Grid, Icon, List, Toast, getPreferenceValues, showToast } from "@raycast/api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlaylistGridItem } from "./PlaylistGridItem";
import { PlaylistListItem } from "./PlaylistListItem";
import { Preferences, SortOrder, Video, YouTubePlaylist } from "./types";
import { useVideoLibrary } from "./useVideoLibrary";
import { VideoGridItem } from "./VideoGridItem";
import { VideoListItem } from "./VideoListItem";
import { extractPlaylistIdFromUrl, isYouTubeUrl, searchYouTube } from "./ytdlp";

const MAX_EMPTY_BATCH_RETRIES = 3;
const RECOMMENDED_PLAYLIST_LIMIT = 5;

function extractVideoIdFromUrl(rawUrl: string): string {
  const match = rawUrl.match(/(?:v=|\/shorts\/|\/live\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : "direct-url";
}

function appendUniqueById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((item) => item.id));
  const uniqueIncoming: T[] = [];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    uniqueIncoming.push(item);
  }
  return uniqueIncoming.length > 0 ? [...existing, ...uniqueIncoming] : existing;
}

export default function SearchVideosCommand() {
  const prefs = getPreferenceValues<Preferences>();
  const prefLayout: "list" | "grid" = prefs.searchLayout === "grid" ? "grid" : "list";
  const columns = parseInt(prefs.gridColumns || "5", 10);
  const pageSize = Math.max(1, parseInt(prefs.resultCount || "15", 10));

  const [layoutOverride, setLayoutOverride] = useState<"list" | "grid" | null>(null);
  const prevPrefLayoutRef = useRef(prefLayout);
  if (prevPrefLayoutRef.current !== prefLayout) {
    prevPrefLayoutRef.current = prefLayout;
    if (layoutOverride !== null) {
      setLayoutOverride(null);
    }
  }
  const layoutMode = layoutOverride ?? prefLayout;

  const [searchText, setSearchText] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("relevance");
  const [videoResults, setVideoResults] = useState<Video[]>([]);
  const [playlistResults, setPlaylistResults] = useState<YouTubePlaylist[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [isShowingDetail, setIsShowingDetail] = useState(true);

  const activeSearchRef = useRef<{ key: string; controller: AbortController | null }>({
    key: "",
    controller: null,
  });
  const nextStartRef = useRef(1);
  const isLoadingMoreRef = useRef(false);
  const seenVideoIdsRef = useRef<Set<string>>(new Set());
  const seenPlaylistIdsRef = useRef<Set<string>>(new Set());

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

  const handleToggleDetail = useCallback(() => {
    setIsShowingDetail((prev) => !prev);
  }, []);

  const handleToggleLayout = useCallback(() => {
    setLayoutOverride((prev) => {
      const current = prev ?? prefLayout;
      return current === "list" ? "grid" : "list";
    });
  }, [prefLayout]);

  // Run debounced yt-dlp search when query or sort/filter order changes
  useEffect(() => {
    activeSearchRef.current.controller?.abort();
    activeSearchRef.current.controller = null;
    isLoadingMoreRef.current = false;
    setIsLoadingMore(false);
    setHasMore(false);
    nextStartRef.current = 1;
    seenVideoIdsRef.current.clear();
    seenPlaylistIdsRef.current.clear();

    const query = searchText.trim();
    const requestKey = `${query}::${sortOrder}`;
    activeSearchRef.current.key = requestKey;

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
      activeSearchRef.current.controller = controller;
      setIsLoading(true);
      searchYouTube(query, sortOrder, controller.signal, {
        start: 1,
        count: pageSize,
        includePlaylists: true,
      })
        .then(({ videos, playlists: foundPlaylists, hasMore: more, nextStart }) => {
          if (controller.signal.aborted || activeSearchRef.current.key !== requestKey) return;
          seenVideoIdsRef.current = new Set(videos.map((v) => v.id));
          seenPlaylistIdsRef.current = new Set(foundPlaylists.map((p) => p.id));
          nextStartRef.current = nextStart;
          setVideoResults(videos);
          setPlaylistResults(foundPlaylists);
          setHasMore(more);
          setIsLoading(false);
        })
        .catch((error: Error) => {
          if (error.name !== "AbortError" && activeSearchRef.current.key === requestKey) {
            setIsLoading(false);
            setHasMore(false);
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
  }, [searchText, sortOrder, pageSize]);

  const handleLoadMore = useCallback(async () => {
    const query = searchText.trim();
    if (!query || !hasMore || isLoading || isLoadingMoreRef.current) return;
    if (isYouTubeUrl(query) || extractPlaylistIdFromUrl(query)) return;

    const requestKey = `${query}::${sortOrder}`;
    if (activeSearchRef.current.key !== requestKey) return;

    const controller = new AbortController();
    activeSearchRef.current.controller = controller;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);

    try {
      for (let attempt = 0; attempt < MAX_EMPTY_BATCH_RETRIES; attempt++) {
        const result = await searchYouTube(query, sortOrder, controller.signal, {
          start: nextStartRef.current,
          count: pageSize,
          includePlaylists: false,
        });

        if (controller.signal.aborted || activeSearchRef.current.key !== requestKey) return;
        nextStartRef.current = result.nextStart;

        if (sortOrder === "playlists") {
          const newPlaylists: YouTubePlaylist[] = [];
          for (const pl of result.playlists) {
            if (!seenPlaylistIdsRef.current.has(pl.id)) {
              seenPlaylistIdsRef.current.add(pl.id);
              newPlaylists.push(pl);
            }
          }
          if (newPlaylists.length > 0) {
            setPlaylistResults((prev) => appendUniqueById(prev, newPlaylists));
            setHasMore(result.hasMore);
            return;
          }
        } else {
          const newVideos: Video[] = [];
          for (const video of result.videos) {
            if (!seenVideoIdsRef.current.has(video.id)) {
              seenVideoIdsRef.current.add(video.id);
              newVideos.push(video);
            }
          }
          if (newVideos.length > 0) {
            setVideoResults((prev) => appendUniqueById(prev, newVideos));
            setHasMore(result.hasMore);
            return;
          }
        }

        if (!result.hasMore) {
          setHasMore(false);
          return;
        }
      }

      setHasMore(false);
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError" && activeSearchRef.current.key === requestKey) {
        setHasMore(false);
        showToast({
          style: Toast.Style.Failure,
          title: "Failed to load more results",
          message: error.message,
        });
      }
    } finally {
      if (activeSearchRef.current.key === requestKey) {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [searchText, sortOrder, pageSize, hasMore, isLoading]);

  const trimmedQuery = searchText.trim();
  const isQueryEmpty = trimmedQuery === "";
  const isDirectInput =
    !isQueryEmpty && (isYouTubeUrl(trimmedQuery) || extractPlaylistIdFromUrl(trimmedQuery) !== null);
  const isShowingRecents = isQueryEmpty && prefs.showRecentVideos && recentVideos.length > 0;
  const displayedVideos = isQueryEmpty ? (prefs.showRecentVideos ? recentVideos : []) : videoResults;
  const playlistLimit = layoutMode === "grid" ? columns : RECOMMENDED_PLAYLIST_LIMIT;
  const displayedPlaylists = isQueryEmpty
    ? []
    : sortOrder === "playlists"
      ? playlistResults
      : playlistResults.slice(0, playlistLimit);

  const hasAnyResults = displayedVideos.length > 0 || displayedPlaylists.length > 0;
  const canPaginate = !isQueryEmpty && !isDirectInput && !isLoading && hasAnyResults;
  const pagination = canPaginate
    ? {
        pageSize,
        hasMore,
        onLoadMore: handleLoadMore,
      }
    : undefined;

  const switchLayoutAction = (
    <Action
      title={layoutMode === "list" ? "Switch to Grid View" : "Switch to List View"}
      icon={layoutMode === "list" ? Icon.AppWindowGrid3x3 : Icon.AppWindowList}
      shortcut={{ modifiers: ["cmd", "shift"], key: "v" }}
      onAction={handleToggleLayout}
    />
  );

  const buildRecentActions = (videoId: string) =>
    isShowingRecents ? (
      <>
        <Action
          title="Remove from Recent Videos"
          icon={Icon.Trash}
          style={Action.Style.Destructive}
          shortcut={{ modifiers: ["ctrl"], key: "x" }}
          onAction={() => handleRemoveRecent(videoId)}
        />
        <Action
          title="Clear All Recent Videos"
          icon={Icon.Trash}
          style={Action.Style.Destructive}
          onAction={handleClearRecents}
        />
      </>
    ) : undefined;

  const emptyTitle = isQueryEmpty ? "Search YouTube" : "No Results Found";
  const emptyDescription = isQueryEmpty
    ? "Type a query above or paste a YouTube video/playlist link to play in IINA."
    : "Try a different search query or filter.";
  const emptyIcon = sortOrder === "playlists" ? Icon.List : Icon.Video;

  if (layoutMode === "grid") {
    return (
      <Grid
        columns={columns}
        aspectRatio="16/9"
        fit={Grid.Fit.Fill}
        isLoading={isLoading || isLoadingMore}
        filtering={false}
        searchText={searchText}
        onSearchTextChange={setSearchText}
        searchBarPlaceholder="Search YouTube videos & playlists or paste URL..."
        pagination={pagination}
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
            icon={emptyIcon}
            title={emptyTitle}
            description={emptyDescription}
            actions={<ActionPanel>{switchLayoutAction}</ActionPanel>}
          />
        ) : (
          <>
            {displayedPlaylists.length > 0 && (
              <Grid.Section title={sortOrder === "playlists" ? "Playlists" : "Recommended Playlists"}>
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
                    viewActions={switchLayoutAction}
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
                    viewActions={switchLayoutAction}
                    extraActions={buildRecentActions(video.id)}
                  />
                ))}
              </Grid.Section>
            )}
          </>
        )}
      </Grid>
    );
  }

  return (
    <List
      isLoading={isLoading || isLoadingMore}
      isShowingDetail={isShowingDetail}
      filtering={false}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Search YouTube videos & playlists or paste URL..."
      pagination={pagination}
      searchBarAccessory={
        <List.Dropdown
          tooltip="Sort & Filter Results"
          value={sortOrder}
          onChange={(newValue) => setSortOrder(newValue as SortOrder)}
        >
          <List.Dropdown.Item title="Relevance" value="relevance" icon={Icon.MagnifyingGlass} />
          <List.Dropdown.Item title="Upload Date" value="date" icon={Icon.Calendar} />
          <List.Dropdown.Item title="View Count" value="views" icon={Icon.Eye} />
          <List.Dropdown.Item title="Playlists Only" value="playlists" icon={Icon.List} />
        </List.Dropdown>
      }
    >
      {!hasAnyResults && !isLoading ? (
        <List.EmptyView
          icon={emptyIcon}
          title={emptyTitle}
          description={emptyDescription}
          actions={<ActionPanel>{switchLayoutAction}</ActionPanel>}
        />
      ) : (
        <>
          {displayedPlaylists.length > 0 && (
            <List.Section title={sortOrder === "playlists" ? "Playlists" : "Recommended Playlists"}>
              {displayedPlaylists.map((playlist) => (
                <PlaylistListItem
                  key={`pl-${playlist.id}`}
                  playlist={playlist}
                  savedPlaylist={savedPlaylistsBySourceId.get(playlist.id)}
                  likedVideos={likedVideos}
                  subscribedChannels={subscribedChannels}
                  playlists={playlists}
                  isShowingDetail={isShowingDetail}
                  onToggleDetail={handleToggleDetail}
                  extraViewActions={switchLayoutAction}
                  onLikedChange={setLikedVideos}
                  onSubscribedChange={setSubscribedChannels}
                  onPlaylistsChange={setPlaylists}
                  onSavePlaylist={handleSaveYouTubePlaylist}
                />
              ))}
            </List.Section>
          )}

          {displayedVideos.length > 0 && (
            <List.Section title={isShowingRecents ? "Recent Videos" : "Videos"}>
              {displayedVideos.map((video) => (
                <VideoListItem
                  key={video.id}
                  video={video}
                  isLiked={likedIds.has(video.id)}
                  isSubscribed={isChannelSubscribed(video)}
                  playlists={playlists}
                  isShowingDetail={isShowingDetail}
                  onToggleDetail={handleToggleDetail}
                  extraViewActions={switchLayoutAction}
                  onPlayInIINA={handlePlayInIINA}
                  onOpenInBrowser={handleOpenInBrowser}
                  onToggleLike={handleToggleLike}
                  onToggleSubscribe={(v) => handleToggleSubscribe(v, handleChannelResolved)}
                  onAddToPlaylist={handleAddToPlaylist}
                  onPlaylistCreated={handlePlaylistCreated}
                  extraActions={buildRecentActions(video.id)}
                />
              ))}
            </List.Section>
          )}
        </>
      )}
    </List>
  );
}
