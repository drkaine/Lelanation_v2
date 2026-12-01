import { describe, expect, it } from 'vitest';
import { applyOtpFlags, isOtpPlayer, otpFlagsSql, otpKey } from '../../../../src/services/OtpFlagService.js';

const settings = { thresholdPct: 70, minGames: 10, patchWindow: 3 };

describe('isOtpPlayer', () => {
  it('OTP : >= seuil sur un champion et >= minGames', () => {
    expect(isOtpPlayer({ games: 10, topChampionGames: 7 }, settings)).toBe(true);
  });
  it('sous le seuil : pas OTP', () => {
    expect(isOtpPlayer({ games: 10, topChampionGames: 6 }, settings)).toBe(false);
  });
  it('trop peu de parties : pas OTP même à 100 %', () => {
    expect(isOtpPlayer({ games: 9, topChampionGames: 9 }, settings)).toBe(false);
  });
});

describe('otpFlagsSql : OTP par champion depuis player_champion_pool, N derniers patchs', () => {
  it('seuil float8, minGames et fenêtre de patchs en paramètres', () => {
    const { text, values } = otpFlagsSql(settings);
    expect(text).toContain('INSERT INTO otp_players (puuid, champion_id');
    expect(text).toContain('FROM player_champion_pool');
    expect(text).not.toMatch(/FROM participants/);
    expect(text).toContain('::float8');
    expect(text).toMatch(/LIMIT \$3/);
    expect(text).not.toMatch(/game_name|summoner_name|riot_id/i);
    expect(values).toEqual([0.7, 10, 3]);
  });
});

const participant = (puuid: string, teamId: 100 | 200, championId = 1) => ({ puuid, teamId, championId, otp: false });

describe('applyOtpFlags : participant = son flag ; équipe/match = au moins un OTP', () => {
  it('marque les participants et les équipes', () => {
    const payload = {
      participants: [participant('a', 100), participant('b', 100), participant('c', 200)],
      teamStats: { otp: false, otpTeam100: false, otpTeam200: false },
    };
    applyOtpFlags(payload, new Set([otpKey('b', 1)]));
    expect(payload.participants.map((p) => p.otp)).toEqual([false, true, false]);
    expect(payload.teamStats).toEqual({ otp: true, otpTeam100: true, otpTeam200: false });
  });
  it('aucun OTP : tout à false', () => {
    const payload = { participants: [participant('a', 200)], teamStats: { otp: true, otpTeam100: true, otpTeam200: true } };
    applyOtpFlags(payload, new Set());
    expect(payload.teamStats).toEqual({ otp: false, otpTeam100: false, otpTeam200: false });
  });
});

describe('applyOtpFlags : OTP seulement sur son champion', () => {
  it('OTP Graves qui joue Kindred → pas OTP sur ce match', () => {
    const payload = { participants: [participant('a', 100, 203)], teamStats: { otp: true, otpTeam100: true, otpTeam200: true } };
    applyOtpFlags(payload, new Set([otpKey('a', 104)]));
    expect(payload.participants[0]!.otp).toBe(false);
    expect(payload.teamStats.otp).toBe(false);
  });
});
