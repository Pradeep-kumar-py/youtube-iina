import {
  Action,
  ActionPanel,
  Grid,
  Icon,
  LocalStorage,
  Toast,
  getPreferenceValues,
  open,
  openExtensionPreferences,
  showToast,
} from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FilterMode, Preferences, Video } from "./types";
import { VideoDetail } from "./VideoDetail";
import { fetchSubscriptions, formatCompactNumber, isYouTubeUrl, searchVideos } from "./ytdlp";

const RECENT_VIDEOS_KEY = "recent-videos";
const MAX_RECENT_VIDEOS = 15;

function extractVideoIdFromUrl(rawUrl: string): string {
  const match = rawUrl.match(/(?:v=|\/shorts\/|\/live\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : "direct-url";
}

export default function Command() {
  const prefs = getPreferenceValues<Preferences>();
  const columns = parseInt(prefs.gridColumns || "5", 10);

  const [searchText, setSearchText] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("relevance");
  const [results, setResults] = useState<Video[]>([]);
  const [subscriptions, setSubscriptions] = useState<Video[]>([]);
  const [recentVideos, setRecentVideos] = useState<Video[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Load Recent Videos history on mount
  useEffect(() => {
    LocalStorage.getItem<string>(RECENT_VIDEOS_KEY).then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRecentVideos(parsed);
      } catch {
        // Ignore corrupted cache
      }
    });
  }, []);

  const saveToRecents = useCallback(async (video: Video) => {
    setRecentVideos((prev) => {
      const updated = [{ ...video, watchedAt: Date.now() }, ...prev.filter((v) => v.id !== video.id)].slice(
        0,
        MAX_RECENT_VIDEOS
      );
      LocalStorage.setItem(RECENT_VIDEOS_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  const removeFromRecents = useCallback(async (id: string) => {
    setRecentVideos((prev) => {
      const updated = prev.filter((v) => v.id !== id);
      LocalStorage.setItem(RECENT_VIDEOS_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  const clearRecents = useCallback(async () => {
    await LocalStorage.removeItem(RECENT_VIDEOS_KEY);
    setRecentVideos([]);
    await showToast({ style: Toast.Style.Success, title: "Recent videos cleared" });
  }, []);

  const handlePlayInIINA = useCallback(
    async (video: Video) => {
      await saveToRecents(video);
      await open(video.url, "com.colliderli.iina");
    },
    [saveToRecents]
  );

  const handleOpenInBrowser = useCallback(
    async (video: Video) => {
      await saveToRecents(video);
      await open(video.url);
    },
    [saveToRecents]
  );

  const loadSubscriptions = useCallback((signal: AbortSignal) => {
    setIsLoading(true);
    fetchSubscriptions(signal)
      .then((videos) => {
        setSubscriptions(videos);
        setIsLoading(false);
      })
      .catch((error: Error) => {
        if (error.name !== "AbortError") {
          setIsLoading(false);
          showToast({
            style: Toast.Style.Failure,
            title: "Failed to load subscriptions",
            message: error.message,
          });
        }
      });
  }, []);

  // Fetch Subscriptions when switched to "subscriptions" mode
  useEffect(() => {
    if (filterMode !== "subscriptions") return;
    const controller = new AbortController();
    loadSubscriptions(controller.signal);
    return () => controller.abort();
  }, [filterMode, loadSubscriptions]);

  // Run debounced yt-dlp search in search modes
  useEffect(() => {
    if (filterMode === "subscriptions") return;

    const query = searchText.trim();
    if (!query) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    // Instant card when user pastes a direct YouTube URL
    if (isYouTubeUrl(query)) {
      const normalizedUrl = query.startsWith("http") ? query : `https://${query}`;
      const id = extractVideoIdFromUrl(normalizedUrl);
      setResults([
        {
          id,
          title: normalizedUrl,
          url: normalizedUrl,
          channel: "Direct YouTube Link",
          thumbnail: id !== "direct-url" ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : "",
        },
      ]);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setIsLoading(true);
      searchVideos(query, filterMode, controller.signal)
        .then((videos) => {
          setResults(videos);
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
  }, [searchText, filterMode]);

  const isShowingRecents =
    filterMode !== "subscriptions" && searchText.trim() === "" && prefs.showRecentVideos && recentVideos.length > 0;

  // Decide which list of videos to render
  const displayedVideos = useMemo(() => {
    if (filterMode === "subscriptions") {
      const q = searchText.trim().toLowerCase();
      if (!q) return subscriptions;
      return subscriptions.filter(
        (v) => v.title.toLowerCase().includes(q) || v.channel.toLowerCase().includes(q)
      );
    }

    if (searchText.trim() === "") {
      return prefs.showRecentVideos ? recentVideos : [];
    }

    return results;
  }, [filterMode, searchText, subscriptions, prefs.showRecentVideos, recentVideos, results]);

  const renderItemActions = (video: Video) => {
    const playIINAAction = (
      <Action key="iina" title="Play in IINA" icon={Icon.Play} onAction={() => handlePlayInIINA(video)} />
    );
    const detailsAction = (
      <Action.Push
        key="details"
        title="Show Details"
        icon={Icon.Sidebar}
        target={<VideoDetail video={video} onPlayInIINA={handlePlayInIINA} />}
      />
    );
    const browserAction = (
      <Action
        key="browser"
        title="Open in Browser"
        icon={Icon.Globe}
        shortcut={{ modifiers: ["cmd"], key: "o" }}
        onAction={() => handleOpenInBrowser(video)}
      />
    );

    // Order first 2 actions so Enter = Primary Action and ⌘+Enter = Details (or IINA when Details is primary)
    let primaryActions: React.ReactNode[];
    if (prefs.primaryAction === "browser") {
      primaryActions = [browserAction, detailsAction, playIINAAction];
    } else if (prefs.primaryAction === "details") {
      primaryActions = [detailsAction, playIINAAction, browserAction];
    } else {
      primaryActions = [playIINAAction, detailsAction, browserAction];
    }

    return (
      <ActionPanel>
        <ActionPanel.Section>{primaryActions}</ActionPanel.Section>
        <ActionPanel.Section>
          <Action.CopyToClipboard
            title="Copy Video URL"
            content={video.url}
            shortcut={{ modifiers: ["cmd"], key: "c" }}
          />
          {filterMode === "subscriptions" && (
            <Action
              title="Refresh Subscriptions"
              icon={Icon.ArrowClockwise}
              shortcut={{ modifiers: ["cmd"], key: "r" }}
              onAction={() => {
                const controller = new AbortController();
                loadSubscriptions(controller.signal);
              }}
            />
          )}
          {isShowingRecents && (
            <>
              <Action
                title="Remove from Recent Videos"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={{ modifiers: ["ctrl"], key: "x" }}
                onAction={() => removeFromRecents(video.id)}
              />
              <Action
                title="Clear All Recent Videos"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                onAction={clearRecents}
              />
            </>
          )}
        </ActionPanel.Section>
        <ActionPanel.Section>
          <Action
            title="Open Extension Preferences"
            icon={Icon.Gear}
            shortcut={{ modifiers: ["cmd", "shift"], key: "," }}
            onAction={openExtensionPreferences}
          />
        </ActionPanel.Section>
      </ActionPanel>
    );
  };

  return (
    <Grid
      columns={columns}
      aspectRatio="16/9"
      fit={Grid.Fit.Fill}
      isLoading={isLoading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder={
        filterMode === "subscriptions" ? "Filter your subscriptions..." : "Search YouTube or paste URL..."
      }
      searchBarAccessory={
        <Grid.Dropdown
          tooltip="Filter & Sort"
          value={filterMode}
          onChange={(newValue) => setFilterMode(newValue as FilterMode)}
        >
          <Grid.Dropdown.Item title="Relevance" value="relevance" icon={Icon.MagnifyingGlass} />
          <Grid.Dropdown.Item title="Upload Date" value="date" icon={Icon.Calendar} />
          <Grid.Dropdown.Item title="View Count" value="views" icon={Icon.Eye} />
          <Grid.Dropdown.Item title="Subscriptions" value="subscriptions" icon={Icon.Video} />
        </Grid.Dropdown>
      }
    >
      {displayedVideos.length === 0 && !isLoading ? (
        <Grid.EmptyView
          icon={Icon.Video}
          title={filterMode === "subscriptions" ? "No Subscription Videos Found" : "Search YouTube"}
          description={
            filterMode === "subscriptions"
              ? "Make sure you're logged into YouTube in Chrome, or press ⌘R to refresh."
              : "Type a query above or paste a YouTube link to play directly in IINA."
          }
        />
      ) : (
        <Grid.Section title={isShowingRecents ? "Recent Videos" : undefined}>
          {displayedVideos.map((video) => {
            const metaParts = [
              video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : "",
              video.durationString || "",
              video.channel,
            ].filter(Boolean);

            return (
              <Grid.Item
                key={video.id}
                content={video.thumbnail || Icon.Video}
                title={video.title}
                subtitle={metaParts.join(" • ")}
                actions={renderItemActions(video)}
              />
            );
          })}
        </Grid.Section>
      )}
    </Grid>
  );
}