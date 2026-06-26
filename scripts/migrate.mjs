import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is missing. Add your Neon connection string before running migrations.");
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);

await sql`
  create table if not exists route_cache (
    cache_key text primary key,
    event_id text not null,
    provider text not null,
    profile text not null,
    origin_lng double precision not null,
    origin_lat double precision not null,
    destination_lng double precision not null,
    destination_lat double precision not null,
    geometry jsonb not null,
    distance_meters double precision,
    duration_seconds double precision,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )
`;

await sql`
  create table if not exists geocode_cache (
    query text primary key,
    lng double precision not null,
    lat double precision not null,
    label text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )
`;

await sql`
  create table if not exists event_preferences (
    event_id text primary key,
    route_mode text not null check (route_mode in ('straight', 'directions')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )
`;

await sql`
  create table if not exists manual_location_overrides (
    event_id text primary key,
    label text not null,
    lng double precision not null,
    lat double precision not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )
`;

console.log("Tourmap database schema is ready.");
