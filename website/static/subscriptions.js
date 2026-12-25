// Start with the directory so profiles with no videos still appear in Manage.
export function subscriptionFeed({ channels, owner }, videos, subscribed) {
  const followed = new Map();
  for (const [key, item] of channels) {
    if (subscribed(item)) followed.set(key, { item, total:0 });
  }
  const items = [];
  for (const video of videos) {
    if (video.unknown_channel) continue;
    const profile = followed.get(owner(video));
    if (!profile) continue;
    profile.total++;
    items.push(video);
  }
  const profiles = [...followed.values()].sort((a,b) => a.item.channel.localeCompare(b.item.channel));
  return { items, profiles };
}

// Use exact handles only when they identify one source in the directory.
export function subscriptionRedirects(profiles) {
  const redirects = new Map();
  const handles = new Map();
  for (const profile of profiles) {
    for (const source of profile.sources || [profile]) {
      if (profile.sources) redirects.set(source.channel_id, profile);
      const handle = source.uploader_id;
      if (handle) handles.set(handle, handles.has(handle) ? null : profile);
    }
  }
  for (const [handle, profile] of handles) {
    if (profile?.sources && !redirects.has(handle)) redirects.set(handle, profile);
  }
  return redirects;
}

export function mergedSubscriptions(values, redirects) {
  return [...new Set(values.map(id => redirects.get(id)?.channel_id || id))];
}
