"use strict";

const { del, list } = require("@vercel/blob");

const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const VOICE_PATH = new RegExp(`^voice/(\\d{4}-\\d{2}-\\d{2})/${UUID}\\.(?:webm|json)$`, "i");
const READ_PATH = new RegExp(`^read/(\\d{4}-\\d{2}-\\d{2})/${UUID}\\.json$`, "i");

function utcDate(pathname) {
  const match = VOICE_PATH.exec(pathname) || READ_PATH.exec(pathname);
  if (!match) return null;
  const date = new Date(`${match[1]}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== match[1]) return null;
  return date;
}

async function oldBlobs(prefix, cutoff) {
  const pathnames = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor });
    for (const blob of page.blobs) {
      const date = utcDate(blob.pathname);
      if (date && date < cutoff) pathnames.push(blob.pathname);
    }
    if (!page.hasMore) break;
    if (!page.cursor) throw new Error("blob_list_missing_cursor");
    cursor = page.cursor;
  } while (cursor);
  return pathnames;
}

module.exports = async (req, res) => {
  const cronSecret = process.env.CRON_SECRET;
  const authorization = req.headers && req.headers.authorization;
  if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: "unauthorized" });
  }
  if (req.method !== "GET") return res.status(405).json({ error: "method" });

  try {
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const cutoff = new Date(todayUtc - 90 * DAY_MS);
    const pathnames = [
      ...await oldBlobs("voice/", cutoff),
      ...await oldBlobs("read/", cutoff)
    ];
    let deleted = 0;
    for (let i = 0; i < pathnames.length; i += 100) {
      const batch = pathnames.slice(i, i + 100);
      await del(batch);
      deleted += batch.length;
    }
    return res.status(200).json({ deleted });
  } catch (error) {
    console.error("blob retention failed", error);
    return res.status(500).json({ error: "retention_failed" });
  }
};
