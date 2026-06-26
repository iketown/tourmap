import type { TourRange } from "./types";

const TOURS_DATABASE_ID = "43b10cfd-e7a3-4407-ac9e-43b8b1537b74";
const TOURS_DATA_SOURCE_ID = "c1aa4d3d-6b09-475d-b83c-43b3ff72c448";
const DAYS_DATA_SOURCE_ID = "36a747af-406c-8062-ad95-000be17a04b0";

type NotionProperty = {
  type: string;
  title?: Array<{ plain_text: string }>;
  date?: { start: string; end: string | null; time_zone: string | null } | null;
  relation?: Array<{ id: string }>;
  rollup?: {
    type: string;
    date?: { start: string; end: string | null; time_zone: string | null } | null;
  };
};

type NotionPage = {
  id: string;
  properties: Record<string, NotionProperty>;
};

export async function fetchTourRanges(): Promise<TourRange[]> {
  const tourPages = await queryDataSource(process.env.NOTION_TOURS_DATA_SOURCE_ID ?? TOURS_DATA_SOURCE_ID);

  return tourPages
    .map((page) => {
      const start = readRollupDate(page.properties.firstDate);
      const end = readRollupDate(page.properties.lastDate) ?? start;
      if (!start || !end) return null;

      return {
        id: page.id,
        title: readTitle(page.properties.tour_id) || "Untitled tour",
        start: start.slice(0, 10),
        end: end.slice(0, 10),
        dayCount: readRelationIds(page.properties.Days).length || daysBetween(start, end) + 1
      };
    })
    .filter((tour): tour is TourRange => Boolean(tour))
    .sort((a, b) => a.start.localeCompare(b.start));
}

export async function canReadTours() {
  try {
    await retrieveDatabase(process.env.NOTION_TOURS_DATABASE_ID ?? TOURS_DATABASE_ID);
    await retrieveDataSource(process.env.NOTION_DAYS_DATA_SOURCE_ID ?? DAYS_DATA_SOURCE_ID);
    return true;
  } catch {
    return false;
  }
}

async function queryDataSource(dataSourceId: string) {
  const pages: NotionPage[] = [];
  let cursor: string | null = null;

  do {
    const body: Record<string, unknown> = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;

    const result = await notionRequest<{ results: NotionPage[]; has_more: boolean; next_cursor: string | null }>(
      `/data_sources/${dataSourceId}/query`,
      {
        method: "POST",
        body
      }
    );
    pages.push(...result.results);
    cursor = result.has_more ? result.next_cursor : null;
  } while (cursor);

  return pages;
}

async function retrieveDatabase(databaseId: string) {
  return notionRequest(`/databases/${databaseId}`, { method: "GET" });
}

async function retrieveDataSource(dataSourceId: string) {
  return notionRequest(`/data_sources/${dataSourceId}`, { method: "GET" });
}

function readTitle(prop?: NotionProperty) {
  return prop?.title?.map((item) => item.plain_text).join("") || null;
}

function readRollupDate(prop?: NotionProperty) {
  return prop?.rollup?.date?.start ?? null;
}

function readRelationIds(prop?: NotionProperty) {
  return prop?.relation?.map((item) => item.id) ?? [];
}

function daysBetween(a: string, b: string) {
  const start = new Date(`${a.slice(0, 10)}T00:00:00`);
  const end = new Date(`${b.slice(0, 10)}T00:00:00`);
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}

async function notionRequest<T>(path: string, options: { method: "GET" | "POST"; body?: unknown }): Promise<T> {
  if (!process.env.NOTION_API_KEY) {
    throw new Error("NOTION_API_KEY is missing.");
  }

  const response = await fetch(`https://api.notion.com/v1${path}`, {
    method: options.method,
    headers: {
      Authorization: `Bearer ${process.env.NOTION_API_KEY}`,
      "Notion-Version": "2026-03-11",
      "Content-Type": "application/json"
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store"
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.message ?? `Notion request failed with ${response.status}.`);
  }

  return payload as T;
}
