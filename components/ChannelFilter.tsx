"use client";

// Channel filter for the posts list. A plain <select> that navigates, preserving
// the active status filter. (Status Links on the same page preserve `channel`
// via the server-side filterHref helper.)

export function ChannelFilter({
  channels,
  current,
  status,
}: {
  channels: { id: number; label: string }[];
  current: number | null;
  status: string | null;
}) {
  function go(value: string) {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (value) p.set("channel", value);
    const qs = p.toString();
    window.location.href = qs ? `/posts?${qs}` : "/posts";
  }

  return (
    <select
      value={current ?? ""}
      onChange={(e) => go(e.target.value)}
      className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-sm text-neutral-600"
    >
      <option value="">全部频道</option>
      {channels.map((c) => (
        <option key={c.id} value={c.id}>
          {c.label}
        </option>
      ))}
    </select>
  );
}
