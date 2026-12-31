import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export interface DownloadEventRecord {
  version: string;
  os: string;
  arch: string;
  format: string;
  asset: string;
  country: string;
  userAgent: string;
}

export interface NeonDownloadSummary {
  enabled: boolean;
  totalEvents: number;
  last24h: number;
  last7d: number;
  byOs: Record<string, number>;
  byArch: Record<string, number>;
  byVersion: Array<{ version: string; count: number }>;
  byCountry: Array<{ country: string; count: number }>;
}

let cachedSql: NeonQueryFunction<false, false> | null = null;
let cachedUrl: string | null = null;
let schemaReady = false;
let schemaPromise: Promise<void> | null = null;

/**
 * Lazily initializes the Neon serverless HTTP SQL client so Next.js builds
 * never crash before `DATABASE_URL` / `POSTGRES_URL` is provisioned.
 */
function getSql(): NeonQueryFunction<false, false> | null {
  const url = (process.env.DATABASE_URL ?? process.env.POSTGRES_URL)?.trim();
  if (!url) return null;
  if (!cachedSql || cachedUrl !== url) {
    cachedSql = neon(url);
    cachedUrl = url;
    schemaReady = false;
    schemaPromise = null;
  }
  return cachedSql;
}

async function ensureSchema(sql: NeonQueryFunction<false, false>): Promise<void> {
  if (schemaReady) return;
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS download_events (
          id BIGSERIAL PRIMARY KEY,
          version TEXT NOT NULL,
          os TEXT NOT NULL,
          arch TEXT NOT NULL,
          format TEXT NOT NULL,
          asset TEXT NOT NULL,
          country TEXT NOT NULL DEFAULT 'unknown',
          user_agent TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_download_events_created_at
        ON download_events (created_at DESC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_download_events_os_arch
        ON download_events (os, arch)
      `;
      schemaReady = true;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

export function isNeonConfigured(): boolean {
  return Boolean((process.env.DATABASE_URL ?? process.env.POSTGRES_URL)?.trim());
}

/**
 * Records a single download event into Neon Postgres.
 * Returns `true` when persisted, or `false` if Neon isn't configured yet.
 */
export async function recordDownloadEvent(event: DownloadEventRecord): Promise<boolean> {
  const sql = getSql();
  if (!sql) return false;
  await ensureSchema(sql);
  await sql`
    INSERT INTO download_events (version, os, arch, format, asset, country, user_agent)
    VALUES (
      ${event.version.slice(0, 64)},
      ${event.os.slice(0, 32)},
      ${event.arch.slice(0, 32)},
      ${event.format.slice(0, 64)},
      ${event.asset.slice(0, 200)},
      ${event.country.slice(0, 16)},
      ${event.userAgent.slice(0, 256)}
    )
  `;
  return true;
}

/**
 * Queries aggregated download metrics directly from Neon Postgres.
 */
export async function getNeonDownloadSummary(): Promise<NeonDownloadSummary> {
  const sql = getSql();
  if (!sql) {
    return {
      enabled: false,
      totalEvents: 0,
      last24h: 0,
      last7d: 0,
      byOs: {},
      byArch: {},
      byVersion: [],
      byCountry: [],
    };
  }

  await ensureSchema(sql);

  const [totalsRows, osRows, archRows, versionRows, countryRows] = await Promise.all([
    sql`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::int AS last_24h,
        COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7d
      FROM download_events
    `,
    sql`
      SELECT os, COUNT(*)::int AS count
      FROM download_events
      GROUP BY os
      ORDER BY count DESC
    `,
    sql`
      SELECT arch, COUNT(*)::int AS count
      FROM download_events
      GROUP BY arch
      ORDER BY count DESC
    `,
    sql`
      SELECT version, COUNT(*)::int AS count
      FROM download_events
      GROUP BY version
      ORDER BY count DESC
      LIMIT 20
    `,
    sql`
      SELECT country, COUNT(*)::int AS count
      FROM download_events
      GROUP BY country
      ORDER BY count DESC
      LIMIT 20
    `,
  ]);

  const totals = totalsRows[0] as { total?: number; last_24h?: number; last_7d?: number } | undefined;
  const byOs: Record<string, number> = {};
  for (const row of osRows as Array<{ os: string; count: number }>) {
    byOs[row.os] = Number(row.count) || 0;
  }
  const byArch: Record<string, number> = {};
  for (const row of archRows as Array<{ arch: string; count: number }>) {
    byArch[row.arch] = Number(row.count) || 0;
  }

  return {
    enabled: true,
    totalEvents: Number(totals?.total) || 0,
    last24h: Number(totals?.last_24h) || 0,
    last7d: Number(totals?.last_7d) || 0,
    byOs,
    byArch,
    byVersion: (versionRows as Array<{ version: string; count: number }>).map((r) => ({
      version: r.version,
      count: Number(r.count) || 0,
    })),
    byCountry: (countryRows as Array<{ country: string; count: number }>).map((r) => ({
      country: r.country,
      count: Number(r.count) || 0,
    })),
  };
}
