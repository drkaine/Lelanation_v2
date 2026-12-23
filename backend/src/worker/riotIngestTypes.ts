/** Riot match DTO shapes used by match ingest workers (loosely typed for partial API payloads). */

export interface RiotLeagueEntryDto {
  leagueId?: string
  queueType?: string
  tier?: string
  rank?: string
  summonerId?: string
  puuid?: string
  leaguePoints?: number
  wins?: number
  losses?: number
}
