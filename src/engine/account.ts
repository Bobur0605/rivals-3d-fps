import type { Difficulty } from './weapons/config';

export type AccountProvider = 'ghost' | 'google';
export type PlayerActivity = 'lobby' | 'bot' | 'training' | 'online_match';

export const NICKNAME_REGEX = /^[A-Za-z0-9_]{2,12}$/;
export const NICKNAME_MAX_LEN = 12;

export function sanitizeNicknameInput(raw: string): string {
  return String(raw || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, NICKNAME_MAX_LEN);
}

export function validateNickname(raw: string, allowEmpty = false): string | null {
  const trimmed = String(raw || '').trim();
  if (allowEmpty && trimmed.length === 0) return null;
  if (trimmed.length < 2) {
    return "Nik kamida 2 ta belgidan iborat bo'lishi kerak.";
  }
  if (trimmed.length > NICKNAME_MAX_LEN) {
    return `Nik ko'pi bilan ${NICKNAME_MAX_LEN} ta belgidan iborat bo'lishi kerak.`;
  }
  if (!NICKNAME_REGEX.test(trimmed)) {
    return 'Faqat harflar (A-Z), sonlar (0-9) va pastga chiziqcha (_) ishlatish mumkin.';
  }
  return null;
}

export interface AccountStats {
  matchesPlayed: number;
  wins: number;
  kills: number;
  headshots: number;
}

export interface PlayerAccount {
  id: string;
  playerCode: string;
  provider: AccountProvider;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  level: number;
  totalXp: number;
  xpInLevel: number;
  xpForNextLevel: number;
  progressPct: number;
  coins: number;
  stats: AccountStats;
  createdAt: string;
  updatedAt: string;
  localOnly?: boolean;
}

export interface MatchReward {
  source: 'bot' | 'online';
  xpGained: number;
  coinsGained: number;
  kills: number;
  headshots: number;
  won: boolean;
  oldLevel: number;
  newLevel: number;
  leveledUp: boolean;
}

export interface AuthConfig {
  googleEnabled: boolean;
  googleClientId: string;
  storage: 'postgres' | 'json';
  persistent?: boolean;
}

export interface FriendEntry {
  id: string;
  playerCode: string;
  name: string;
  level: number;
  provider: AccountProvider;
  avatarUrl: string | null;
  friendshipId: string;
  updatedAt: string;
  online: boolean;
  inRoom: boolean;
  roomCode: string | null;
  roomPhase: string | null;
  activity?: PlayerActivity;
  inGame?: boolean;
}

export interface PlayerSearchResult {
  id: string;
  playerCode: string;
  name: string;
  level: number;
  provider: AccountProvider;
  avatarUrl: string | null;
  relation: 'none' | 'friends' | 'incoming' | 'outgoing';
  online: boolean;
  inRoom: boolean;
  roomCode: string | null;
  roomPhase: string | null;
  activity?: PlayerActivity;
  inGame?: boolean;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderPlayerCode: string;
  recipientId: string;
  body: string;
  createdAt: string;
}

export interface FriendsOverview {
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsId {
  initialize: (opts: {
    client_id: string;
    callback: (resp: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    ux_mode?: 'popup' | 'redirect';
  }) => void;
  renderButton: (
    parent: HTMLElement,
    opts: {
      type?: 'standard' | 'icon';
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      logo_alignment?: 'left' | 'center';
      width?: number | string;
      locale?: string;
    }
  ) => void;
  disableAutoSelect?: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const TOKEN_KEY = 'rivals3d_auth_token';
const ACCOUNT_CACHE_KEY = 'rivals3d_account_cache';

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 1,
  delayMs = 1500
): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.status < 500 || attempt === retries) {
        return res;
      }
    } catch (err) {
      lastErr = err;
      if (attempt === retries) throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw lastErr;
}

function xpRequiredForLevel(level: number): number {
  const lvl = Math.max(1, Math.floor(level));
  return 100 + (lvl - 1) * 50;
}

function computeLocalLevel(totalXp: number): {
  level: number;
  xpInLevel: number;
  xpForNextLevel: number;
  progressPct: number;
} {
  let level = 1;
  let rem = Math.max(0, Math.floor(totalXp));
  while (level < 999) {
    const need = xpRequiredForLevel(level);
    if (rem < need) {
      return {
        level,
        xpInLevel: rem,
        xpForNextLevel: need,
        progressPct: Math.min(100, Math.round((rem / need) * 100)),
      };
    }
    rem -= need;
    level += 1;
  }
  return { level: 999, xpInLevel: rem, xpForNextLevel: xpRequiredForLevel(999), progressPct: 100 };
}

function sanitizeLocalName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_]/g, '').slice(0, NICKNAME_MAX_LEN);
  if (cleaned.length >= 2) return cleaned;
  return `Ghost_${Math.floor(1000 + Math.random() * 9000)}`;
}

let gisScriptPromise: Promise<boolean> | null = null;

function loadGoogleIdentityScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-gis-sdk="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.google?.accounts?.id)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.gisSdk = 'true';
    script.onload = () => resolve(Boolean(window.google?.accounts?.id));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

export class AccountManager {
  public account: PlayerAccount | null = null;
  public token: string | null = null;
  public config: AuthConfig = {
    googleEnabled: false,
    googleClientId: '',
    storage: 'json',
  };
  public serverReachable = true;

  private googleInitializedClientId = '';
  private activeGoogleHandler: ((credential: string) => void) | null = null;

  public onAccountChange?: (account: PlayerAccount | null) => void;

  constructor() {
    this.token = this.readStoredToken();
    this.account = this.readCachedAccount();
  }

  private readStoredToken(): string | null {
    try {
      const val = localStorage.getItem(TOKEN_KEY);
      return val && val.trim() ? val.trim() : null;
    } catch {
      return null;
    }
  }

  private writeStoredToken(token: string | null): void {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Ignore storage access errors
    }
  }

  private readCachedAccount(): PlayerAccount | null {
    try {
      const raw = localStorage.getItem(ACCOUNT_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PlayerAccount;
      if (parsed && typeof parsed.id === 'string' && typeof parsed.name === 'string') {
        return parsed;
      }
    } catch {
      // Ignore malformed cache
    }
    return null;
  }

  private writeCachedAccount(account: PlayerAccount | null): void {
    try {
      if (account) localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify(account));
      else localStorage.removeItem(ACCOUNT_CACHE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }

  private setSession(token: string | null, account: PlayerAccount | null): void {
    this.token = token;
    this.account = account;
    this.writeStoredToken(token);
    this.writeCachedAccount(account);
    this.onAccountChange?.(account);
  }

  public applyServerAccount(account: PlayerAccount): void {
    this.account = account;
    this.writeCachedAccount(account);
    this.onAccountChange?.(account);
  }

  public async bootstrap(): Promise<PlayerAccount | null> {
    await this.fetchConfig();

    if (this.token) {
      try {
        const res = await fetchWithRetry(
          '/api/account/me',
          {
            headers: { Authorization: `Bearer ${this.token}` },
            cache: 'no-store',
          },
          1,
          1800
        );
        if (res.ok) {
          this.serverReachable = true;
          const data = (await res.json()) as { account: PlayerAccount };
          this.applyServerAccount(data.account);
          return data.account;
        }
        if (res.status === 401) {
          this.serverReachable = true;
          this.setSession(null, null);
          return null;
        }
        if (res.status >= 500) {
          this.serverReachable = false;
          return this.account;
        }
      } catch {
        this.serverReachable = false;
        return this.account;
      }
    }

    // If user previously played offline as a local-only ghost and server is now back, keep account usable
    if (this.account?.localOnly) {
      if (this.serverReachable) {
        try {
          const synced = await this.createGhostAccount(this.account.name);
          return synced;
        } catch {
          return this.account;
        }
      }
      return this.account;
    }

    return null;
  }

  public async fetchConfig(): Promise<AuthConfig> {
    try {
      const res = await fetchWithRetry('/api/auth/config', { cache: 'no-store' }, 1, 1500);
      if (res.ok) {
        const data = (await res.json()) as Partial<AuthConfig>;
        this.serverReachable = true;
        this.config = {
          googleEnabled: Boolean(data.googleEnabled && data.googleClientId),
          googleClientId: String(data.googleClientId || ''),
          storage: data.storage === 'postgres' ? 'postgres' : 'json',
          persistent: Boolean(data.persistent),
        };
      } else if (res.status >= 500) {
        this.serverReachable = false;
      }
    } catch {
      this.serverReachable = false;
    }
    return this.config;
  }

  public async createGhostAccount(rawName?: string): Promise<PlayerAccount> {
    const trimmed = String(rawName || '').trim();
    const nickErr = validateNickname(trimmed, true);
    if (nickErr) {
      throw new Error(nickErr);
    }
    try {
      const res = await fetch('/api/auth/ghost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (res.ok) {
        this.serverReachable = true;
        const data = (await res.json()) as { token: string; account: PlayerAccount };
        this.setSession(data.token, data.account);
        return data.account;
      }
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.status < 500) {
        throw new Error(errData.error || 'Ghost akkaunt yaratishda xatolik');
      }
    } catch (err) {
      if (err instanceof Error && !/fetch|network/i.test(err.message) && this.serverReachable) {
        throw err;
      }
    }

    // Graceful offline local Ghost fallback when backend server isn't started yet
    this.serverReachable = false;
    const now = new Date().toISOString();
    const localAcc: PlayerAccount = {
      id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      playerCode: String(10_000_000 + Math.floor(Math.random() * 90_000_000)),
      provider: 'ghost',
      name: sanitizeLocalName(trimmed),
      email: null,
      avatarUrl: null,
      level: 1,
      totalXp: 0,
      xpInLevel: 0,
      xpForNextLevel: xpRequiredForLevel(1),
      progressPct: 0,
      coins: 0,
      stats: { matchesPlayed: 0, wins: 0, kills: 0, headshots: 0 },
      createdAt: now,
      updatedAt: now,
      localOnly: true,
    };
    this.setSession(null, localAcc);
    return localAcc;
  }

  public async authenticateWithGoogle(
    credential: string,
    linkCurrent = false
  ): Promise<{ account: PlayerAccount; upgraded: boolean }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (linkCurrent && this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers,
      body: JSON.stringify({ credential, linkCurrent }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      account?: PlayerAccount;
      upgraded?: boolean;
      error?: string;
    };

    if (!res.ok || !data.account || !data.token) {
      throw new Error(data.error || 'Google akkaunt bilan kirishda xatolik');
    }

    this.serverReachable = true;
    this.setSession(data.token, data.account);
    return { account: data.account, upgraded: Boolean(data.upgraded) };
  }

  public async updateDisplayName(rawName: string): Promise<PlayerAccount> {
    const trimmed = String(rawName || '').trim();
    const nickErr = validateNickname(trimmed, false);
    if (nickErr) {
      throw new Error(nickErr);
    }

    if (this.token) {
      const res = await fetch('/api/account/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.token}`,
        },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        account?: PlayerAccount;
        error?: string;
      };
      if (!res.ok || !data.account) {
        throw new Error(data.error || "Ismni saqlab bo'lmadi");
      }
      this.applyServerAccount(data.account);
      return data.account;
    }

    if (this.account) {
      const updated: PlayerAccount = {
        ...this.account,
        name: trimmed,
        updatedAt: new Date().toISOString(),
      };
      this.applyServerAccount(updated);
      return updated;
    }

    throw new Error('Avval akkauntga kiring');
  }

  public async recordBotMatch(params: {
    difficulty: Difficulty;
    playerScore: number;
    botScore: number;
    headshots: number;
    won: boolean;
  }): Promise<MatchReward | null> {
    if (!this.account) return null;

    if (this.token) {
      try {
        const res = await fetchWithRetry(
          '/api/rewards/bot-match',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${this.token}`,
            },
            body: JSON.stringify(params),
          },
          1,
          1500
        );
        if (res.ok) {
          const data = (await res.json()) as { account: PlayerAccount; reward: MatchReward };
          this.applyServerAccount(data.account);
          return data.reward;
        }
        if (res.status < 500) {
          return null;
        }
      } catch {
        // Network error -> fall through to local offline progression below
      }
    }

    // Local fallback calculation when server is offline
    const mult = params.difficulty === 'easy' ? 0.8 : params.difficulty === 'hard' ? 1.35 : 1.0;
    const kills = Math.max(0, Math.min(5, Math.floor(params.playerScore)));
    const hs = Math.max(0, Math.min(15, Math.floor(params.headshots)));
    const xpGained = Math.max(10, Math.round((kills * 15 + hs * 8 + 20 + (params.won ? 60 : 0)) * mult));
    const coinsGained = Math.max(10, Math.round((kills * 12 + hs * 6 + 15 + (params.won ? 50 : 0)) * mult));
    const oldLevel = this.account.level;
    const nextTotalXp = this.account.totalXp + xpGained;
    const lvl = computeLocalLevel(nextTotalXp);

    const updated: PlayerAccount = {
      ...this.account,
      totalXp: nextTotalXp,
      level: lvl.level,
      xpInLevel: lvl.xpInLevel,
      xpForNextLevel: lvl.xpForNextLevel,
      progressPct: lvl.progressPct,
      coins: this.account.coins + coinsGained,
      stats: {
        matchesPlayed: this.account.stats.matchesPlayed + 1,
        wins: this.account.stats.wins + (params.won ? 1 : 0),
        kills: this.account.stats.kills + kills,
        headshots: this.account.stats.headshots + hs,
      },
      updatedAt: new Date().toISOString(),
    };
    this.applyServerAccount(updated);

    return {
      source: 'bot',
      xpGained,
      coinsGained,
      kills,
      headshots: hs,
      won: params.won,
      oldLevel,
      newLevel: updated.level,
      leveledUp: updated.level > oldLevel,
    };
  }

  public async recordBotRound(params: {
    difficulty: Difficulty;
    won: boolean;
    headshot: boolean;
  }): Promise<MatchReward | null> {
    if (!this.account) return null;

    if (this.token) {
      try {
        const res = await fetchWithRetry(
          '/api/rewards/bot-round',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${this.token}`,
            },
            body: JSON.stringify(params),
          },
          1,
          1200
        );
        if (res.ok) {
          const data = (await res.json()) as { account: PlayerAccount; reward: MatchReward };
          this.applyServerAccount(data.account);
          return data.reward;
        }
        if (res.status < 500) {
          return null;
        }
      } catch {
        // Network error -> fall through to local offline progression below
      }
    }

    const mult = params.difficulty === 'easy' ? 0.8 : params.difficulty === 'hard' ? 1.35 : 1.0;
    const isWon = Boolean(params.won);
    const isHs = isWon && Boolean(params.headshot);
    const xpGained = Math.max(4, Math.round((isWon ? 28 + (isHs ? 10 : 0) : 6) * mult));
    const coinsGained = Math.max(4, Math.round((isWon ? 22 + (isHs ? 8 : 0) : 5) * mult));
    const oldLevel = this.account.level;
    const nextTotalXp = this.account.totalXp + xpGained;
    const lvl = computeLocalLevel(nextTotalXp);

    const updated: PlayerAccount = {
      ...this.account,
      totalXp: nextTotalXp,
      level: lvl.level,
      xpInLevel: lvl.xpInLevel,
      xpForNextLevel: lvl.xpForNextLevel,
      progressPct: lvl.progressPct,
      coins: this.account.coins + coinsGained,
      stats: {
        matchesPlayed: this.account.stats.matchesPlayed + 1,
        wins: this.account.stats.wins + (isWon ? 1 : 0),
        kills: this.account.stats.kills + (isWon ? 1 : 0),
        headshots: this.account.stats.headshots + (isHs ? 1 : 0),
      },
      updatedAt: new Date().toISOString(),
    };
    this.applyServerAccount(updated);

    return {
      source: 'bot',
      xpGained,
      coinsGained,
      kills: isWon ? 1 : 0,
      headshots: isHs ? 1 : 0,
      won: isWon,
      oldLevel,
      newLevel: updated.level,
      leveledUp: updated.level > oldLevel,
    };
  }

  public async renderGoogleButton(
    container: HTMLElement,
    options: {
      mode: 'login' | 'link';
      onCredential: (credential: string) => void;
    }
  ): Promise<boolean> {
    if (!this.config.googleEnabled || !this.config.googleClientId) {
      container.innerHTML = '';
      return false;
    }

    const loaded = await loadGoogleIdentityScript();
    const gis = window.google?.accounts?.id;
    if (!loaded || !gis) {
      return false;
    }

    this.activeGoogleHandler = options.onCredential;
    if (this.googleInitializedClientId !== this.config.googleClientId) {
      gis.initialize({
        client_id: this.config.googleClientId,
        ux_mode: 'popup',
        auto_select: false,
        callback: (resp) => {
          if (resp?.credential && this.activeGoogleHandler) {
            this.activeGoogleHandler(resp.credential);
          }
        },
      });
      this.googleInitializedClientId = this.config.googleClientId;
    }

    container.innerHTML = '';
    const width = Math.min(340, Math.max(220, Math.round(container.clientWidth || 280)));
    gis.renderButton(container, {
      type: 'standard',
      theme: 'filled_black',
      size: 'large',
      text: options.mode === 'link' ? 'continue_with' : 'signin_with',
      shape: 'rectangular',
      logo_alignment: 'left',
      width,
    });
    return true;
  }

  public setGoogleHandler(handler: ((credential: string) => void) | null): void {
    this.activeGoogleHandler = handler;
  }

  public signOut(): void {
    try {
      window.google?.accounts?.id?.disableAutoSelect?.();
    } catch {
      // Ignore GIS error
    }
    this.setSession(null, null);
  }

  public async fetchFriends(): Promise<FriendsOverview> {
    if (!this.token) {
      return { friends: [], incoming: [], outgoing: [] };
    }
    const res = await fetchWithRetry(
      '/api/friends',
      {
        headers: { Authorization: `Bearer ${this.token}` },
        cache: 'no-store',
      },
      1,
      1000
    );
    const data = (await res.json().catch(() => ({}))) as Partial<FriendsOverview> & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || "Do'stlar ro'yxatini yuklab bo'lmadi");
    }
    return {
      friends: Array.isArray(data.friends) ? data.friends : [],
      incoming: Array.isArray(data.incoming) ? data.incoming : [],
      outgoing: Array.isArray(data.outgoing) ? data.outgoing : [],
    };
  }

  public async searchPlayers(query: string): Promise<PlayerSearchResult[]> {
    if (!this.token) return [];
    const res = await fetch(`/api/friends/search?q=${encodeURIComponent(query)}`, {
      headers: { Authorization: `Bearer ${this.token}` },
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as {
      players?: PlayerSearchResult[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Qidirishda xatolik yuz berdi");
    }
    return Array.isArray(data.players) ? data.players : [];
  }

  public async sendFriendRequest(targetId: string): Promise<{ status: string; autoAccepted?: boolean }> {
    if (!this.token) throw new Error('Avval akkauntga kiring');
    const res = await fetch('/api/friends/request', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({ targetId }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      autoAccepted?: boolean;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "So'rov yuborib bo'lmadi");
    }
    return { status: data.status || 'pending', autoAccepted: Boolean(data.autoAccepted) };
  }

  public async respondFriendRequest(requesterId: string, accept: boolean): Promise<void> {
    if (!this.token) throw new Error('Avval akkauntga kiring');
    const res = await fetch('/api/friends/respond', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({ requesterId, accept }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error || "So'rovga javob berib bo'lmadi");
    }
  }

  public async removeFriend(targetId: string): Promise<void> {
    if (!this.token) throw new Error('Avval akkauntga kiring');
    const res = await fetch('/api/friends/remove', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({ targetId }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error || "Do'stni o'chirib bo'lmadi");
    }
  }

  public async fetchDirectMessages(friendId: string): Promise<DirectMessage[]> {
    if (!this.token || !friendId) return [];
    const res = await fetch(`/api/chat/dm?friendId=${encodeURIComponent(friendId)}`, {
      headers: { Authorization: `Bearer ${this.token}` },
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as {
      messages?: DirectMessage[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Chat xabarlarini yuklab bo'lmadi");
    }
    return Array.isArray(data.messages) ? data.messages : [];
  }
}
