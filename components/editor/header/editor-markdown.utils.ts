import {
  differenceInDays,
  differenceInHours,
  differenceInMinutes,
  differenceInSeconds,
  format,
  isSameYear,
  isToday,
  isValid,
  isYesterday,
  parseISO,
} from "date-fns";

export function formatLastEditedTimestamp(isoString: string): string {
  const date = parseISO(isoString);
  if (!isValid(date)) return "Recently";
  const timeStr = format(date, "h:mm a");
  if (isToday(date)) return `Today at ${timeStr}`;
  if (isYesterday(date)) return `Yesterday at ${timeStr}`;
  return `${format(date, isSameYear(date, new Date()) ? "MMM d" : "MMM d, yyyy")} at ${timeStr}`;
}

export function formatRelativeEdited(isoString: string): string {
  const date = parseISO(isoString);
  if (!isValid(date)) return "Saved";
  const now = new Date();
  const diffSec = Math.max(0, differenceInSeconds(now, date));
  if (diffSec < 60) return "Edited just now";
  const diffMin = differenceInMinutes(now, date);
  if (diffMin < 60) return `Edited ${diffMin}m ago`;
  const diffHr = differenceInHours(now, date);
  if (diffHr < 24) return `Edited ${diffHr}h ago`;
  const diffDays = differenceInDays(now, date);
  if (diffDays < 30) return `Edited ${diffDays}d ago`;
  return `Edited ${format(date, "MMM d, yyyy")}`;
}

export function splitLeadingHeading(markdownBody: string): { title: string; body: string } {
  const match = markdownBody.match(/^[ \t]*#[ \t]+([^\r\n]*)(?:\r?\n\r?\n|\r?\n|$)/);
  if (!match) {
    return { title: "", body: markdownBody };
  }
  return {
    title: match[1] ?? "",
    body: markdownBody.slice(match[0].length),
  };
}

export function combineLeadingHeading(title: string, body: string): string {
  const cleanTitle = title.replace(/\r?\n/g, " ");
  if (!cleanTitle.trim()) {
    return body;
  }
  if (!body.trim()) {
    return `# ${cleanTitle}\n`;
  }
  return `# ${cleanTitle}\n\n${body}`;
}
