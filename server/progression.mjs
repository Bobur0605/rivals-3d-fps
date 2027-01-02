export function xpRequiredForLevel(level) {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  return 100 + (lvl - 1) * 50;
}

export function computeLevelState(rawTotalXp) {
  const totalXp = Math.max(0, Math.floor(Number(rawTotalXp) || 0));
  let level = 1;
  let remaining = totalXp;

  while (level < 999) {
    const needed = xpRequiredForLevel(level);
    if (remaining < needed) {
      return {
        totalXp,
        level,
        xpInLevel: remaining,
        xpForNextLevel: needed,
        progressPct: Math.min(100, Math.round((remaining / needed) * 100)),
      };
    }
    remaining -= needed;
    level += 1;
  }

  return {
    totalXp,
    level: 999,
    xpInLevel: remaining,
    xpForNextLevel: xpRequiredForLevel(999),
    progressPct: 100,
  };
}

const BOT_DIFF_MULT = {
  easy: 0.8,
  medium: 1.0,
  hard: 1.35,
};

export function calculateBotMatchReward({ difficulty, playerScore, botScore, headshots, won }) {
  const diff = Object.prototype.hasOwnProperty.call(BOT_DIFF_MULT, difficulty) ? difficulty : 'medium';
  const mult = BOT_DIFF_MULT[diff];
  const pScore = Math.max(0, Math.min(5, Math.floor(Number(playerScore) || 0)));
  const bScore = Math.max(0, Math.min(5, Math.floor(Number(botScore) || 0)));
  const isWon = Boolean(won) && pScore >= 5 && pScore > bScore;
  const hs = Math.max(0, Math.min(15, Math.floor(Number(headshots) || 0)));

  const baseXp = pScore * 15 + hs * 8 + 20 + (isWon ? 60 : 0);
  const baseCoins = pScore * 12 + hs * 6 + 15 + (isWon ? 50 : 0);

  return {
    source: 'bot',
    difficulty: diff,
    won: isWon,
    kills: pScore,
    headshots: hs,
    xpGained: Math.max(10, Math.round(baseXp * mult)),
    coinsGained: Math.max(10, Math.round(baseCoins * mult)),
  };
}

export function calculateBotRoundReward({ difficulty, won, headshot }) {
  const diff = Object.prototype.hasOwnProperty.call(BOT_DIFF_MULT, difficulty) ? difficulty : 'medium';
  const mult = BOT_DIFF_MULT[diff];
  const isWon = Boolean(won);
  const isHs = isWon && Boolean(headshot);

  const baseXp = isWon ? 28 + (isHs ? 10 : 0) : 6;
  const baseCoins = isWon ? 22 + (isHs ? 8 : 0) : 5;

  return {
    source: 'bot',
    difficulty: diff,
    won: isWon,
    kills: isWon ? 1 : 0,
    headshots: isHs ? 1 : 0,
    xpGained: Math.max(4, Math.round(baseXp * mult)),
    coinsGained: Math.max(4, Math.round(baseCoins * mult)),
  };
}

export function calculateOnlineMatchReward({ kills, headshots, teamRoundsWon, won }) {
  const safeKills = Math.max(0, Math.min(80, Math.floor(Number(kills) || 0)));
  const safeHs = Math.max(0, Math.min(safeKills + 15, Math.floor(Number(headshots) || 0)));
  const safeRounds = Math.max(0, Math.min(10, Math.floor(Number(teamRoundsWon) || 0)));
  const isWon = Boolean(won);

  const xpGained = safeKills * 30 + safeHs * 12 + safeRounds * 8 + 40 + (isWon ? 140 : 0);
  const coinsGained = safeKills * 25 + safeHs * 10 + safeRounds * 6 + 30 + (isWon ? 120 : 0);

  return {
    source: 'online',
    won: isWon,
    kills: safeKills,
    headshots: safeHs,
    xpGained,
    coinsGained,
  };
}
