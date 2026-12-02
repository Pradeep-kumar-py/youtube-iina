import { Action, ActionPanel, Clipboard, Form, Icon, List, Toast, showToast, useNavigation } from "@raycast/api";
import { readFile } from "fs/promises";
import { useCallback, useEffect, useState } from "react";
import { getSubscribedChannels, importSubscribedChannels, subscribeChannel, unsubscribeChannel } from "./storage";
import { SubscribedChannel } from "./types";

interface ManageChannelsProps {
  onChannelsChanged?: (channels: SubscribedChannel[]) => void;
}

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function buildTakeoutCsv(channels: SubscribedChannel[]): string {
  const header = "Channel Id,Channel Url,Channel Title";
  const rows = channels.map((ch) => {
    const url = ch.url || `https://www.youtube.com/channel/${ch.id}`;
    return `${escapeCsvField(ch.id)},${escapeCsvField(url)},${escapeCsvField(ch.title)}`;
  });
  return [header, ...rows].join("\n");
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

function parseTakeoutCsv(csvText: string): Omit<SubscribedChannel, "subscribedAt">[] {
  const lines = csvText.split(/\r?\n/);
  const parsed: Omit<SubscribedChannel, "subscribedAt">[] = [];

  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    const id = cols[0];
    if (!id || !id.startsWith("UC")) continue;

    const url = cols[1] || `https://www.youtube.com/channel/${id}`;
    const title = cols[2] || id;
    parsed.push({ id, url, title });
  }

  return parsed;
}

function ImportCsvForm({ onImported }: { onImported: (channels: SubscribedChannel[]) => void }) {
  const { pop } = useNavigation();
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(values: { csvFiles: string[]; csvText: string }) {
    setIsSubmitting(true);
    try {
      let rawCsv = values.csvText?.trim() || "";
      if (values.csvFiles && values.csvFiles.length > 0) {
        rawCsv = await readFile(values.csvFiles[0], "utf8");
      }

      if (!rawCsv) {
        await showToast({
          style: Toast.Style.Failure,
          title: "No CSV provided",
          message: "Select a subscriptions.csv file or paste its contents.",
        });
        setIsSubmitting(false);
        return;
      }

      const extracted = parseTakeoutCsv(rawCsv);
      if (extracted.length === 0) {
        await showToast({
          style: Toast.Style.Failure,
          title: "No valid channels found",
          message: "Expected Google Takeout subscriptions.csv format (Channel Id, Channel Url, Channel Title).",
        });
        setIsSubmitting(false);
        return;
      }

      const { addedCount, channels } = await importSubscribedChannels(extracted);
      onImported(channels);
      await showToast({
        style: Toast.Style.Success,
        title: `Imported ${addedCount} new channel${addedCount === 1 ? "" : "s"}`,
        message: addedCount < extracted.length ? `${extracted.length - addedCount} duplicates skipped` : undefined,
      });
      pop();
    } catch (error) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Import failed",
        message: error instanceof Error ? error.message : "Could not read CSV file",
      });
      setIsSubmitting(false);
    }
  }

  return (
    <Form
      isLoading={isSubmitting}
      navigationTitle="Import subscriptions.csv"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Import Channels" icon={Icon.Download} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.Description text="Import your YouTube subscriptions from Google Takeout (YouTube and YouTube Music → subscriptions → subscriptions.csv)." />
      <Form.FilePicker
        id="csvFiles"
        title="subscriptions.csv File"
        allowMultipleSelection={false}
        canChooseDirectories={false}
      />
      <Form.Separator />
      <Form.TextArea
        id="csvText"
        title="Or Paste CSV Content"
        placeholder="Channel Id,Channel Url,Channel Title&#10;UCXuqSBlHAE6Xw-yeJA0Tunw,http://www.youtube.com/channel/UCXuqSBlHAE6Xw-yeJA0Tunw,Linus Tech Tips"
      />
    </Form>
  );
}

function AddChannelForm({ onAdded }: { onAdded: (channels: SubscribedChannel[]) => void }) {
  const { pop } = useNavigation();
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(values: { channelUrl: string }) {
    const raw = values.channelUrl?.trim();
    if (!raw) return;

    setIsSubmitting(true);
    try {
      const normalizedUrl = raw.startsWith("http") ? raw : `https://www.youtube.com/${raw.replace(/^\/+/, "")}`;
      const res = await fetch(normalizedUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" },
      });
      const html = await res.text();

      const idMatch =
        html.match(/<meta\s+itemprop="identifier"\s+content="(UC[a-zA-Z0-9_-]{22})"/) ||
        html.match(/"channelId":"(UC[a-zA-Z0-9_-]{22})"/);

      if (!idMatch) {
        await showToast({
          style: Toast.Style.Failure,
          title: "Channel ID not found",
          message: "Paste a full YouTube channel URL (e.g., https://www.youtube.com/@Fireship).",
        });
        setIsSubmitting(false);
        return;
      }

      const channelId = idMatch[1];
      const titleMatch = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/);
      const title = titleMatch
        ? titleMatch[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        : channelId;

      const { added, channels } = await subscribeChannel({
        id: channelId,
        title,
        url: `https://www.youtube.com/channel/${channelId}`,
      });

      onAdded(channels);
      await showToast({
        style: added ? Toast.Style.Success : Toast.Style.Animated,
        title: added ? `Subscribed to ${title}` : `Already subscribed to ${title}`,
      });
      pop();
    } catch (error) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Failed to add channel",
        message: error instanceof Error ? error.message : "Network error",
      });
      setIsSubmitting(false);
    }
  }

  return (
    <Form
      isLoading={isSubmitting}
      navigationTitle="Add Channel by URL"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Subscribe to Channel" icon={Icon.AddPerson} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="channelUrl"
        title="YouTube Channel URL"
        placeholder="https://www.youtube.com/@Fireship"
        info="Supports @handle URLs, /channel/UC... URLs, or @handle directly."
      />
    </Form>
  );
}

export function ManageChannels({ onChannelsChanged }: ManageChannelsProps) {
  const [channels, setChannels] = useState<SubscribedChannel[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    getSubscribedChannels().then((list) => {
      setChannels(list);
      setIsLoading(false);
    });
  }, []);

  const syncChannels = useCallback(
    (updated: SubscribedChannel[]) => {
      setChannels(updated);
      onChannelsChanged?.(updated);
    },
    [onChannelsChanged]
  );

  const handleUnsubscribe = async (channel: SubscribedChannel) => {
    const updated = await unsubscribeChannel(channel.id);
    syncChannels(updated);
    await showToast({
      style: Toast.Style.Success,
      title: `Unsubscribed from ${channel.title}`,
    });
  };

  const handleExportCsv = async () => {
    const csv = buildTakeoutCsv(channels);
    await Clipboard.copy(csv);
    await showToast({
      style: Toast.Style.Success,
      title: `Exported ${channels.length} channel${channels.length === 1 ? "" : "s"} to Clipboard`,
      message: "Saved in Google Takeout CSV format.",
    });
  };

  return (
    <List isLoading={isLoading} navigationTitle="Manage Subscriptions" searchBarPlaceholder="Filter subscribed channels...">
      {channels.length === 0 && !isLoading ? (
        <List.EmptyView
          icon={Icon.Person}
          title="No Subscribed Channels Yet"
          description="Press ⌘I to import Google Takeout subscriptions.csv, or ⌘N to add a channel by URL."
          actions={
            <ActionPanel>
              <Action.Push
                title="Import subscriptions.csv"
                icon={Icon.Download}
                shortcut={{ modifiers: ["cmd"], key: "i" }}
                target={<ImportCsvForm onImported={syncChannels} />}
              />
              <Action.Push
                title="Add Channel by URL"
                icon={Icon.AddPerson}
                shortcut={{ modifiers: ["cmd"], key: "n" }}
                target={<AddChannelForm onAdded={syncChannels} />}
              />
            </ActionPanel>
          }
        />
      ) : (
        channels.map((channel) => {
          const channelUrl = channel.url || `https://www.youtube.com/channel/${channel.id}`;
          const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`;

          return (
            <List.Item
              key={channel.id}
              icon={Icon.Person}
              title={channel.title}
              subtitle={channel.id}
              actions={
                <ActionPanel>
                  <ActionPanel.Section>
                    <Action.OpenInBrowser title="Open Channel in Browser" url={channelUrl} />
                    <Action.Push
                      title="Add Channel by URL"
                      icon={Icon.AddPerson}
                      shortcut={{ modifiers: ["cmd"], key: "n" }}
                      target={<AddChannelForm onAdded={syncChannels} />}
                    />
                    <Action.Push
                      title="Import subscriptions.csv"
                      icon={Icon.Download}
                      shortcut={{ modifiers: ["cmd"], key: "i" }}
                      target={<ImportCsvForm onImported={syncChannels} />}
                    />
                    <Action
                      title="Export Subscriptions to CSV"
                      icon={Icon.Clipboard}
                      shortcut={{ modifiers: ["cmd"], key: "e" }}
                      onAction={handleExportCsv}
                    />
                  </ActionPanel.Section>
                  <ActionPanel.Section>
                    <Action.CopyToClipboard
                      title="Copy RSS Feed URL"
                      content={rssUrl}
                      shortcut={{ modifiers: ["cmd"], key: "c" }}
                    />
                    <Action
                      title="Unsubscribe"
                      icon={Icon.RemovePerson}
                      style={Action.Style.Destructive}
                      shortcut={{ modifiers: ["ctrl"], key: "x" }}
                      onAction={() => handleUnsubscribe(channel)}
                    />
                  </ActionPanel.Section>
                </ActionPanel>
              }
            />
          );
        })
      )}
    </List>
  );
}