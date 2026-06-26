import type { LngLat } from "./types";

export const AIRPORTS: Record<string, { name: string; coordinates: LngLat }> = {
  ABQ: { name: "Albuquerque International Sunport", coordinates: [-106.6172, 35.0402] },
  ATL: { name: "Hartsfield-Jackson Atlanta International Airport", coordinates: [-84.4277, 33.6407] },
  BHD: { name: "George Best Belfast City Airport", coordinates: [-5.8725, 54.6181] },
  BHX: { name: "Birmingham Airport", coordinates: [-1.7480, 52.4539] },
  BNA: { name: "Nashville International Airport", coordinates: [-86.6782, 36.1263] },
  CLT: { name: "Charlotte Douglas International Airport", coordinates: [-80.9431, 35.2144] },
  DFW: { name: "Dallas/Fort Worth International Airport", coordinates: [-97.0403, 32.8998] },
  DTW: { name: "Detroit Metropolitan Wayne County Airport", coordinates: [-83.3534, 42.2162] },
  DUB: { name: "Dublin Airport", coordinates: [-6.2701, 53.4213] },
  EDI: { name: "Edinburgh Airport", coordinates: [-3.3725, 55.9500] },
  EYW: { name: "Key West International Airport", coordinates: [-81.7596, 24.5561] },
  FSD: { name: "Sioux Falls Regional Airport", coordinates: [-96.7419, 43.5820] },
  IAD: { name: "Dulles International Airport", coordinates: [-77.4558, 38.9531] },
  LAS: { name: "Harry Reid International Airport", coordinates: [-115.1522, 36.0840] },
  LAX: { name: "Los Angeles International Airport", coordinates: [-118.4085, 33.9416] },
  LHR: { name: "Heathrow Airport", coordinates: [-0.4543, 51.4700] },
  MCO: { name: "Orlando International Airport", coordinates: [-81.3081, 28.4312] },
  MIA: { name: "Miami International Airport", coordinates: [-80.2906, 25.7959] },
  MYR: { name: "Myrtle Beach International Airport", coordinates: [-78.9283, 33.6797] },
  OAK: { name: "Oakland International Airport", coordinates: [-122.2210, 37.7126] },
  ORD: { name: "Chicago O'Hare International Airport", coordinates: [-87.9048, 41.9742] },
  PBI: { name: "Palm Beach International Airport", coordinates: [-80.0956, 26.6832] },
  PHL: { name: "Philadelphia International Airport", coordinates: [-75.2411, 39.8744] },
  PHX: { name: "Phoenix Sky Harbor International Airport", coordinates: [-112.0116, 33.4342] },
  RIC: { name: "Richmond International Airport", coordinates: [-77.3197, 37.5052] },
  RSW: { name: "Southwest Florida International Airport", coordinates: [-81.7552, 26.5362] },
  SEA: { name: "Seattle-Tacoma International Airport", coordinates: [-122.3088, 47.4502] },
  SFO: { name: "San Francisco International Airport", coordinates: [-122.3790, 37.6213] },
  STT: { name: "Cyril E. King Airport", coordinates: [-64.9734, 18.3373] },
  TPA: { name: "Tampa International Airport", coordinates: [-82.5332, 27.9755] }
};

export function airportCoordinates(code: string | null | undefined): LngLat | undefined {
  if (!code) return undefined;
  return AIRPORTS[code.trim().toUpperCase()]?.coordinates;
}
