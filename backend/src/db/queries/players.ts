import { sql } from '../client.js'

function getPlayerKeyVersion(): string {
  return process.env.PLAYER_KEY_VERSION || process.env.ENV || 'dev'
}

export async function upsertPlayersIfMissing(puuids: string[], region: string): Promise<void> {
  const deduped = Array.from(new Set(puuids.map((puuid) => String(puuid ?? '').trim()).filter(Boolean))).sort()
  if (deduped.length === 0) return

  await sql`
    INSERT INTO players (puuid, region, puuid_key_version, last_seen, updated_at)
    SELECT x.puuid, ${region}, ${getPlayerKeyVersion()}, NOW(), NOW()
    FROM UNNEST(${sql.array(deduped, 25)}) AS x(puuid)
    ON CONFLICT (puuid) DO NOTHING
  `
}
