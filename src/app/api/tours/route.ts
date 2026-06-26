import { NextResponse } from "next/server";
import { fetchTravelEvents } from "@/lib/notion";
import { canReadTours, fetchTourRanges } from "@/lib/tours";
import type { TourRange, TravelEvent } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  try {
    const toursConfigured = await canReadTours();
    if (!toursConfigured) {
      const fallbackTours = inferTravelBlocks(await fetchTravelEvents(), localDateString(new Date()));
      return NextResponse.json({
        tours: fallbackTours,
        capabilities: { toursConfigured: false },
        error: "Tours and Days are not fully shared with the Notion integration yet."
      });
    }

    const tours = await fetchTourRanges();
    return NextResponse.json({
      tours,
      capabilities: { toursConfigured: true }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown tours API error.";
    return NextResponse.json(
      {
        tours: [],
        capabilities: { toursConfigured: false },
        error: message
      },
      { status: 200 }
    );
  }
}

function inferTravelBlocks(events: TravelEvent[], today: string): TourRange[] {
  const dates = [...new Set(events.map((event) => event.start?.slice(0, 10)).filter(Boolean) as string[])]
    .sort();

  if (!dates.length) return [];

  const blocks: string[][] = [];
  let currentBlock: string[] = [];

  for (const date of dates) {
    const previous = currentBlock.at(-1);
    if (!previous || daysBetween(previous, date) <= 2) {
      currentBlock.push(date);
      continue;
    }

    blocks.push(currentBlock);
    currentBlock = [date];
  }

  if (currentBlock.length) blocks.push(currentBlock);

  return blocks
    .map((block) => ({
      id: `inferred-tour-${block[0]}-${block.at(-1)!}`,
      title: "Inferred travel block",
      start: block[0],
      end: block.at(-1)!,
      dayCount: block.length
    }))
    .filter((tour) => tour.end >= today);
}

function daysBetween(a: string, b: string) {
  const start = new Date(`${a}T00:00:00`);
  const end = new Date(`${b}T00:00:00`);
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
