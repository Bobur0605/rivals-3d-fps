import * as THREE from 'three';
import {
  AccountManager,
  sanitizeNicknameInput,
  validateNickname,
  type DirectMessage,
  type FriendEntry,
  type FriendsOverview,
  type MatchReward,
  type PlayerAccount,
  type PlayerActivity,
  type PlayerSearchResult,
} from './account';
import { buildMap, isValidMapId, MAP_NAMES } from './maps';
import { SoundEngine } from './audio';
import { RivalBot } from './bot';
import { hasLineOfSight, raycastWorld } from './collision';
import { EffectsManager } from './effects';
import { GyroController, type GyroMode } from './gyro';
import { LobbyStage } from './lobbyStage';
import {
  NetClient,
  type LobbyInviteMsg,
  type RoomChatMsg,
  type RoomPlayerInfo,
  type RoomSummary,
  type ServerMsg,
} from './net';
import { PlayerController } from './player';
import { MiniRadar, type RadarBlip } from './radar';
import { RemotePlayer } from './remotePlayer';
import {
  BASE_SENSITIVITY,
  cloneHudLayout,
  DEFAULT_SETTINGS,
  getDefaultHudLayout,
  loadSettings as readStoredSettings,
  mirrorHudLayout,
  saveSettings as writeStoredSettings,
  type LoadoutMode,
  type MobileHudLayout,
  type PrimaryId,
  type TouchPref,
} from './settings';
import { createSkyTexture } from './textures';
import { detectTouchDevice, TouchController, type TouchRefs } from './touch';
import { TrainingRange } from './trainingTargets';
import type { ArenaData, MapId, MoveState } from './types';
import { DIFFICULTIES, WEAPON_ORDER, WEAPONS, type Difficulty, type WeaponId } from './weapons/config';
import { WeaponManager, type DamageEvent } from './weapons/manager';

const STATE_LABELS: Record<MoveState, string> = {
  idle: 'TURISH',
  walk: 'YURISH',
  sprint: 'SPRINT',
  crouch: "O'TIRISH",
  slide: 'SLIDE!',
  air: 'HAVODA',
};

// Keys locked via W3C Keyboard Lock API in desktop fullscreen so Ctrl+W / Ctrl+R / Ctrl+1..6
// reach gameplay instead of closing or reloading the browser tab (Escape stays unlocked for pause).
const GAME_LOCKED_KEYS = [
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyC',
  'KeyR',
  'KeyT',
  'KeyF',
  'KeyN',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Tab',
];

interface NavigatorKeyboardLock {
  lock?: (keyCodes?: string[]) => Promise<void>;
  unlock?: () => void;
}

type MatchPhase = 'menu' | 'countdown' | 'playing' | 'round_end' | 'match_end';
type QualityTier = 'high' | 'balanced' | 'low';

export interface GameHudRefs {
  hud: HTMLElement;
  worldUi: HTMLElement;
  overlay: HTMLElement;
  overlayTag: HTMLElement;
  overlayTitle: HTMLElement;
  overlaySubtitle: HTMLElement;
  statsRow: HTMLElement;
  statScore: HTMLElement;
  statHeadshots: HTMLElement;
  statAccuracy: HTMLElement;
  statDamage: HTMLElement;
  diffSelector: HTMLElement;
  diffGroup: HTMLElement;
  trainingCard: HTMLElement;
  trainingTargetsBtn: HTMLButtonElement;
  menuNav: HTMLElement;
  modalTitle: HTMLElement;
  modalCloseBtn: HTMLButtonElement;
  sumMap: HTMLElement;
  sumMode: HTMLElement;
  sumPrimary: HTMLElement;
  mapSelector: HTMLElement;
  mapFieldGroup: HTMLElement;
  mapLockedNote: HTMLElement;
  mapBadge: HTMLElement;
  gameModeTabs: HTMLElement;
  onlineBox: HTMLElement;
  playerNameInput: HTMLInputElement;
  roomCodeInput: HTMLInputElement;
  mpQuickBtn: HTMLButtonElement;
  mpCreateBtn: HTMLButtonElement;
  mpJoinBtn: HTMLButtonElement;
  mpTypeToggle: HTMLElement;
  mpCreatePass: HTMLInputElement;
  mpPassPrompt: HTMLElement;
  mpPassLabel: HTMLElement;
  mpJoinPass: HTMLInputElement;
  mpPassSubmit: HTMLButtonElement;
  mpPassCancel: HTMLButtonElement;
  mpRoomsTitle: HTMLElement;
  mpRoomsList: HTMLElement;
  mpRefreshBtn: HTMLButtonElement;
  mpBackMenuBtn: HTMLButtonElement;
  mpLocalAvatar: HTMLElement;
  mpRoomMap: HTMLElement;
  mpInviteBtn: HTMLButtonElement;
  mpCopyBtn: HTMLButtonElement;
  mpLeaveBtn: HTMLButtonElement;
  mpBotPanel: HTMLElement;
  mpBotDiffToggle: HTMLElement;
  mpBlueBotMinus: HTMLButtonElement;
  mpBlueBotPlus: HTMLButtonElement;
  mpBlueBotCount: HTMLElement;
  mpRedBotMinus: HTMLButtonElement;
  mpRedBotPlus: HTMLButtonElement;
  mpRedBotCount: HTMLElement;
  mpRoomChat: HTMLElement;
  mpRoomChatList: HTMLElement;
  mpRoomChatForm: HTMLFormElement;
  mpRoomChatInput: HTMLInputElement;
  hudChatBtn: HTMLButtonElement;
  hudChatBox: HTMLElement;
  hudChatFeed: HTMLElement;
  hudChatForm: HTMLFormElement;
  hudChatInput: HTMLInputElement;
  mpSwitchTeamBtn: HTMLButtonElement;
  mpStartBtn: HTMLButtonElement;
  mpStatus: HTMLElement;
  mpRoomPill: HTMLElement;
  mpRoomCode: HTMLElement;
  mpRoomLock: HTMLElement;
  mpPlayerCount: HTMLElement;
  mpPlayersList: HTMLElement;
  pingCounter: HTMLElement;
  modeToggle: HTMLElement;
  primarySelector: HTMLElement;
  radarCanvas: HTMLCanvasElement;
  killFeed: HTMLElement;
  damageDir: HTMLElement;
  playBtn: HTMLButtonElement;
  restartBtn: HTMLButtonElement;
  lobbyBtn: HTMLButtonElement;
  fpsCounter: HTMLElement;
  perfDiag: HTMLElement;
  accountBar: HTMLButtonElement;
  accBarAvatar: HTMLElement;
  accBarName: HTMLElement;
  accBarBadge: HTMLElement;
  accBarLevel: HTMLElement;
  accBarXpFill: HTMLElement;
  accBarCoins: HTMLElement;
  matchRewardCard: HTMLElement;
  rewardLevelupBadge: HTMLElement;
  rewardXpVal: HTMLElement;
  rewardCoinsVal: HTMLElement;
  rewardLevelText: HTMLElement;
  rewardXpFill: HTMLElement;
  authDialog: HTMLDialogElement;
  authDialogClose: HTMLButtonElement;
  ghostAuthForm: HTMLFormElement;
  ghostNameInput: HTMLInputElement;
  ghostSubmitBtn: HTMLButtonElement;
  authGoogleSlot: HTMLElement;
  authGoogleFallbackBtn: HTMLButtonElement;
  authGoogleHint: HTMLElement;
  authStatus: HTMLElement;
  profileDialog: HTMLDialogElement;
  profileDialogClose: HTMLButtonElement;
  profAvatar: HTMLElement;
  profName: HTMLElement;
  profProviderBadge: HTMLElement;
  profPlayerCode: HTMLElement;
  profCopyIdBtn: HTMLButtonElement;
  profEmail: HTMLElement;
  profLevel: HTMLElement;
  profXpProgress: HTMLProgressElement;
  profXpText: HTMLElement;
  profCoins: HTMLElement;
  profStatMatches: HTMLElement;
  profStatWins: HTMLElement;
  profStatKills: HTMLElement;
  profStatHeadshots: HTMLElement;
  profileNameForm: HTMLFormElement;
  profileNameInput: HTMLInputElement;
  profileNameSaveBtn: HTMLButtonElement;
  profLinkGoogleBox: HTMLElement;
  profGoogleLinkSlot: HTMLElement;
  profGoogleLinkFallback: HTMLButtonElement;
  profGoogleLinkHint: HTMLElement;
  profileStatus: HTMLElement;
  profSignoutConfirm: HTMLElement;
  profSignoutConfirmNo: HTMLButtonElement;
  profSignoutConfirmYes: HTMLButtonElement;
  profSwitchBtn: HTMLButtonElement;
  profSignoutBtn: HTMLButtonElement;
  friendsBtn: HTMLButtonElement;
  friendsBadge: HTMLElement;
  friendsDialog: HTMLDialogElement;
  friendsDialogClose: HTMLButtonElement;
  friendsTabs: HTMLElement;
  ftabFriendsCount: HTMLElement;
  ftabRequestsCount: HTMLElement;
  friendsList: HTMLElement;
  friendsDmPanel: HTMLElement;
  friendsDmBack: HTMLButtonElement;
  friendsDmName: HTMLElement;
  friendsDmSub: HTMLElement;
  friendsDmInvite: HTMLButtonElement;
  friendsDmMessages: HTMLElement;
  friendsDmForm: HTMLFormElement;
  friendsDmInput: HTMLInputElement;
  friendsDmSend: HTMLButtonElement;
  friendsInvitesLbl: HTMLElement;
  friendsInvitesList: HTMLElement;
  friendsIncomingList: HTMLElement;
  friendsOutgoingList: HTMLElement;
  friendsSearchForm: HTMLFormElement;
  friendsSearchInput: HTMLInputElement;
  friendsSearchList: HTMLElement;
  friendsStatus: HTMLElement;
  friendsMyId: HTMLElement;
  friendsMyName: HTMLElement;
  friendsCopyIdBtn: HTMLButtonElement;
  inviteToast: HTMLElement;
  inviteToastKicker: HTMLElement;
  inviteToastTitle: HTMLElement;
  inviteToastSub: HTMLElement;
  inviteAcceptBtn: HTMLButtonElement;
  inviteWaitBtn: HTMLButtonElement;
  inviteDeclineBtn: HTMLButtonElement;
  replyToast: HTMLElement;
  replyToastKicker: HTMLElement;
  replyToastText: HTMLElement;
  replyToastClose: HTMLButtonElement;
  resumeLandscape: HTMLElement;
  roundFade: HTMLElement;
  tabScoreboard: HTMLElement;
  tabSbMap: HTMLElement;
  tabSbRound: HTMLElement;
  tabSbBlueScore: HTMLElement;
  tabSbRedScore: HTMLElement;
  tabSbBlueRows: HTMLElement;
  tabSbRedRows: HTMLElement;
  tabSbHint: HTMLElement;
  spectateUi: HTMLElement;
  spectatePrevBtn: HTMLButtonElement;
  spectateNextBtn: HTMLButtonElement;
  spectateName: HTMLElement;
  spectateHpFill: HTMLElement;
  spectateHpVal: HTMLElement;
  spectateHint: HTMLElement;
  diffLabel: HTMLElement;
  sbLeftName: HTMLElement;
  sbRightName: HTMLElement;
  sbTarget: HTMLElement;
  playerScore: HTMLElement;
  botScore: HTMLElement;
  roundLabel: HTMLElement;
  centerBanner: HTMLElement;
  bannerMain: HTMLElement;
  bannerSub: HTMLElement;
  moveState: HTMLElement;
  speedMeter: HTMLElement;
  hpValue: HTMLElement;
  hpFill: HTMLElement;
  crosshair: HTMLElement;
  hitmarker: HTMLElement;
  scopeOverlay: HTMLElement;
  damageVignette: HTMLElement;
  botLabel: HTMLElement;
  botHpFill: HTMLElement;
  remoteLabels: HTMLElement;
  damageLayer: HTMLElement;
  weaponSlots: HTMLElement;
  weaponName: HTMLElement;
  ammoMag: HTMLElement;
  ammoRes: HTMLElement;
  reloadTrack: HTMLElement;
  reloadFill: HTMLElement;
  dashHint: HTMLElement;
  scopeHint: HTMLElement;
  sensSlider: HTMLInputElement;
  sensValue: HTMLElement;
  adsSensSlider: HTMLInputElement;
  adsSensValue: HTMLElement;
  volSlider: HTMLInputElement;
  volValue: HTMLElement;
  fovSlider: HTMLInputElement;
  fovValue: HTMLElement;
  resetSettingsBtn: HTMLButtonElement;
  pauseBtn: HTMLButtonElement;
  settingsSubnav: HTMLElement;
  touchModeToggle: HTMLElement;
  touchSensSlider: HTMLInputElement;
  touchSensValue: HTMLElement;
  mobileAdsSensSlider: HTMLInputElement;
  mobileAdsSensValue: HTMLElement;
  sprintRadiusSlider: HTMLInputElement;
  sprintRadiusValue: HTMLElement;
  btnSizeSlider: HTMLInputElement;
  btnSizeValue: HTMLElement;
  joySizeSlider: HTMLInputElement;
  joySizeValue: HTMLElement;
  btnOpacitySlider: HTMLInputElement;
  btnOpacityValue: HTMLElement;
  leftHandBtn: HTMLButtonElement;
  openHudEditorBtn: HTMLButtonElement;
  gyroModeToggle: HTMLElement;
  gyroSensSlider: HTMLInputElement;
  gyroSensValue: HTMLElement;
  gyroStatus: HTMLElement;
  touch: TouchRefs;
}

export class RivalsGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly skyMat: THREE.MeshBasicMaterial;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly ambientMotes: THREE.Points;
  private qualityTier: QualityTier = 'high';
  private perfSampleFrames = 0;
  private perfSampleTime = 0;
  private perfWarmupTimer = 2.0;
  private diagOpen = false;
  private gpuShortName = 'unknown';
  private diagRenderMsSum = 0;
  private diagCpuMsSum = 0;
  private lastDamageDirOpacity = '';
  private lastVignetteOpacity = '';
  private readonly radarBlips: RadarBlip[] = [];
  private readonly botNameEl: Element | null;
  private lastBotName = '';
  private lastBotHpPct = -1;
  private lastMoveState: MoveState | '' = '';
  private lastSpeedText = '';
  private lastGapText = '';
  private lastWeaponName = '';
  private lastAmmoMag = '';
  private lastAmmoRes = '';
  private lastReloadPct = -1;
  private lastAltLabel: string | null | undefined = undefined;
  private lastActiveSlot: WeaponId | '' = '';
  private readonly lastSlotAmmo: Partial<Record<WeaponId, string>> = {};
  private arena: ArenaData;
  private currentMapId: MapId = 'arena';
  private readonly audio: SoundEngine;
  private readonly effects: EffectsManager;
  private readonly player: PlayerController;
  private readonly bot: RivalBot;
  private readonly trainingRange: TrainingRange;
  private readonly lobbyStage: LobbyStage;
  private readonly remotePlayers = new Map<number, RemotePlayer>();
  private readonly remoteAlertTimers = new Map<number, number>();
  private readonly remoteLabels = new Map<
    number,
    { root: HTMLElement; nameEl: Element; fillEl: HTMLElement; lastName: string; lastHp: number; lastIsAlly: boolean | null }
  >();
  private roomPlayers: RoomPlayerInfo[] = [];
  private roomList: RoomSummary[] = [];
  private myTeam: 0 | 1 = 0;
  private teamScores: [number, number] = [0, 0];
  private onlineRoomPhase = 'waiting';
  private onlineTargetRounds = 10;
  private onlineBotDifficulty: Difficulty = 'medium';
  private readonly onlineBots = new Map<number, RivalBot>();
  private onlineBotSendTimer = 0;
  private readonly onlineRemotePrevPos = new Map<number, THREE.Vector3>();
  private readonly onlineRemoteVel = new Map<number, THREE.Vector3>();
  private lobbyIsPrivate = false;
  private pendingLockedRoomCode = '';
  private onlineSpectating = false;
  private spectateSlot: number | null = null;
  private spectateDelayTimer = 0;
  private spectateSnapCam = true;
  private lastSpectateName = '';
  private lastSpectateHp = -1;
  private tabBoardHeld = false;
  private tabBoardToggled = false;
  private respawnHideTimer = 0;
  private readonly spectateCamPos = new THREE.Vector3();
  private readonly spectateLookPos = new THREE.Vector3();
  private readonly net: NetClient;
  private readonly accountManager = new AccountManager();
  private lastMatchReward: MatchReward | null = null;
  private friendsData: FriendsOverview = { friends: [], incoming: [], outgoing: [] };
  private pendingInvites: LobbyInviteMsg[] = [];
  private activeToastInvite: LobbyInviteMsg | null = null;
  private inviteToastTimer = 0;
  private replyToastTimer = 0;
  private inviteCooldownUntil = new Map<string, number>();
  private inviteCooldownUiTick = 0;
  private activeFriendsTab: 'list' | 'requests' | 'search' = 'list';
  private activeDmFriend: FriendEntry | null = null;
  private readonly dmHistory = new Map<string, DirectMessage[]>();
  private readonly dmUnreadByFriend = new Map<string, number>();
  private roomChatHistory: RoomChatMsg[] = [];
  private hudChatOpen = false;
  private lastSentActivity: PlayerActivity = 'lobby';
  private lastFriendsAccountId: string | null = null;
  private lastFriendsListSig = '';
  private presenceReconnectTimer = 0;
  private disposed = false;
  private readonly weapons: WeaponManager;
  private readonly radar: MiniRadar;
  private readonly touch: TouchController;
  private readonly gyro: GyroController;
  private readonly refs: GameHudRefs;
  private isTouchHardware = detectTouchDevice();
  private readonly isIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
  private readonly isStandalone =
    typeof window !== 'undefined' &&
    Boolean(
      (navigator as Navigator & { standalone?: boolean }).standalone ||
        window.matchMedia?.('(display-mode: fullscreen)').matches ||
        window.matchMedia?.('(display-mode: standalone)').matches
    );
  private iosPortraitDismissed = false;
  private needsOrientationRelock = false;
  private touchPref: TouchPref = 'auto';
  private touchLookSens = 1.0;
  private sprintRadius = 0.72;
  private buttonSize = 1.0;
  private buttonOpacity = 0.85;
  private joySize = 1.0;
  private leftHanded = false;
  private gyroMode: GyroMode = 'off';
  private gyroSens = 1.0;
  private hudLayout: MobileHudLayout = getDefaultHudLayout(false);
  private lastKillShotDir = new THREE.Vector3();
  private hasLastKillShotDir = false;
  private lastKillSourcePos = new THREE.Vector3();
  private hasLastKillSourcePos = false;

  private readonly slotEls = {} as Record<WeaponId, { root: HTMLElement; ammo: HTMLElement; key: HTMLElement }>;

  private gameMode: 'bot' | 'training' | 'online' = 'bot';
  private trainingTargetsEnabled = true;
  private trainingKills = 0;
  private trainingHealTimer = 0;
  private onlineMatchActive = false;
  private netSendTimer = 0;
  private opponentName = 'RAQIB';
  private localName = 'SIZ';
  private loadoutMode: LoadoutMode = 'all';
  private primaryWeapon: PrimaryId = 'rifle';
  private botAlertTimer = 0;
  private damageDirTimer = 0;
  private damageDirAngleDeg = 0;
  private lastKillWeapon = 'RIFLE';
  private lastKillHeadshot = false;

  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private isLocked = false;
  private phase: MatchPhase = 'menu';

  private playerHp = 100;
  private readonly playerMaxHp = 100;
  private playerScore = 0;
  private botScore = 0;
  private roundNumber = 1;
  private phaseTimer = 0;
  private lastCountdownInt = -1;
  private damageFlashTimer = 0;
  private hitmarkerTimer = 0;

  // Match stats
  private totalHeadshots = 0;
  private totalDamage = 0;

  private fpsFrames = 0;
  private fpsTimer = 0;
  private httpPingMs: number | null = null;
  private httpPingTimer = 0;
  private httpPingInFlight = false;
  private lastPingText = '';
  private lastPingTier: '' | 'good' | 'warn' | 'bad' = '';

  private readonly detachPlayerInput: () => void;
  private readonly detachWeaponInput: () => void;
  private readonly projVec = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, refs: GameHudRefs) {
    this.refs = refs;
    this.botNameEl = refs.botLabel.querySelector('.bot-name');

    // Crash-proof WebGL creation for iOS Safari / restricted WebKit GPUs
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'default',
      });
    }
    const initVp = this.getViewportSize();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(initVp.w, initVp.h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    try {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.pmrem.compileEquirectangularShader();
    } catch {
      this.pmrem = null;
    }

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xbde3ff, 75, 195);

    this.camera = new THREE.PerspectiveCamera(78, initVp.w / Math.max(1, initVp.h), 0.05, 320);
    // Important: camera MUST be in the scene so weapon view-models attached to it render!
    this.scene.add(this.camera);

    // Sky dome (smooth high-segment sphere, texture swaps cleanly per map)
    this.skyMat = new THREE.MeshBasicMaterial({ map: createSkyTexture(), side: THREE.BackSide, fog: false });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(235, 48, 28), this.skyMat);
    this.scene.add(sky);

    // Bright daylight lighting (colors update per map)
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x64748b, 0.98);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.55);
    this.sunLight.position.set(36, 58, 28);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 200;
    this.sunLight.shadow.camera.left = -64;
    this.sunLight.shadow.camera.right = 64;
    this.sunLight.shadow.camera.top = 64;
    this.sunLight.shadow.camera.bottom = -64;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);

    // Subtle cool/warm rim backlight for crisp 3D depth on shaded faces & weapons
    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.58);
    this.rimLight.position.set(-34, 28, -32);
    this.scene.add(this.rimLight);

    // Subtle drifting sunlit atmospheric motes (lightweight 120-point GPU layer)
    const moteCount = 120;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 90;
      motePos[i * 3 + 1] = 1.5 + Math.random() * 18;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const moteGeom = new THREE.BufferGeometry();
    moteGeom.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.24,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.ambientMotes = new THREE.Points(moteGeom, moteMat);
    this.scene.add(this.ambientMotes);

    this.audio = new SoundEngine();
    this.effects = new EffectsManager(this.scene);

    // Map (defaults to Arena; switchable live!)
    this.arena = buildMap(this.currentMapId);
    this.scene.add(this.arena.group);
    this.applyAtmosphere(this.arena);

    this.radar = new MiniRadar(refs.radarCanvas, this.arena);

    // Player & Bot
    this.player = new PlayerController(this.camera, this.arena);
    this.player.onJumpPad = () => this.audio.playJumpPad();
    this.player.onDeathLand = () => this.audio.playBodyThud();

    this.bot = new RivalBot(this.arena);
    this.scene.add(this.bot.group);

    this.trainingRange = new TrainingRange();
    this.trainingRange.placeForArena(this.arena);
    this.scene.add(this.trainingRange.group);

    this.lobbyStage = new LobbyStage();
    this.scene.add(this.lobbyStage.group);

    this.qualityTier = this.detectInitialQualityTier();
    this.applyQualityTier(this.qualityTier);

    this.net = new NetClient();
    this.net.setAuthToken(this.accountManager.token);
    this.accountManager.onAccountChange = (acc) => this.handleAccountChanged(acc);
    this.net.onMessage = (msg) => this.handleServerMessage(msg);
    this.net.onStatusChange = (connected, info) => {
      if (connected) {
        if (this.presenceReconnectTimer) {
          window.clearTimeout(this.presenceReconnectTimer);
          this.presenceReconnectTimer = 0;
        }
        this.syncPresenceActivity(true);
        return;
      }
      if (this.gameMode === 'online') {
        this.onlineMatchActive = false;
        this.onlineRoomPhase = 'waiting';
        this.clearRemotePlayers();
        this.refs.onlineBox.classList.remove('in-room');
        this.refs.mpRoomPill.classList.add('hidden');
        this.refs.mpBotPanel.classList.add('hidden');
        this.refs.mpStartBtn.classList.add('hidden');
        this.updateMapSelectorVisibility();
        if (info) this.refs.mpStatus.textContent = info;
      }
      if (!this.disposed && this.accountManager.token && !this.accountManager.account?.localOnly) {
        if (this.presenceReconnectTimer) window.clearTimeout(this.presenceReconnectTimer);
        this.presenceReconnectTimer = window.setTimeout(() => {
          this.presenceReconnectTimer = 0;
          this.ensurePresenceConnected();
        }, 4000);
      }
    };

    // Weapons
    this.weapons = new WeaponManager(
      this.scene,
      this.camera,
      this.arena,
      this.effects,
      this.audio,
      this.player,
      this.bot
    );
    this.weapons.onDamageBot = (evt) => this.handleBotDamaged(evt);
    this.weapons.onSelfDamage = (dmg) => {
      if (this.gameMode === 'online' && this.onlineMatchActive) {
        this.net.send({ type: 'self_damage', damage: dmg });
      } else {
        this.damagePlayer(dmg);
      }
    };
    this.weapons.onExplosionShake = (s) => this.player.addCameraShake(s);
    this.weapons.onLocalShot = (from, to, color, thickness, life, weapon) => {
      if (this.gameMode === 'online' && this.onlineMatchActive) {
        this.net.send({
          type: 'shot',
          from: [from.x, from.y, from.z],
          to: [to.x, to.y, to.z],
          color,
          thickness,
          life,
          weapon,
        });
      }
    };
    this.weapons.onLocalGrenadeThrow = (pos, vel) => {
      if (this.gameMode === 'online' && this.onlineMatchActive) {
        this.net.send({
          type: 'grenade_throw',
          pos: [pos.x, pos.y, pos.z],
          vel: [vel.x, vel.y, vel.z],
        });
      }
    };

    this.detachPlayerInput = this.player.attachInput();
    this.detachWeaponInput = this.weapons.attachInput();

    this.touch = new TouchController(refs.touch, {
      onLook: (dx, dy) => this.player.applyLookDelta(dx, dy),
      onFireChange: (held) => this.weapons.setTouchFire(held),
      onFireTap: () => {
        this.audio.unlock();
        this.weapons.triggerFireTap();
      },
      onAltDown: () => {
        this.audio.unlock();
        this.weapons.triggerSecondaryDown();
      },
      onAltUp: () => {
        this.weapons.triggerSecondaryUp();
      },
      onJump: () => this.player.triggerJump(),
      onSlidePress: () => this.player.triggerSlidePress(),
      onSlideHold: (held) => this.player.setTouchCrouch(held),
      onReload: () => this.weapons.tryReload(),
      onEditorSave: (layout, opacity, sprintRadius) => {
        this.hudLayout = cloneHudLayout(layout);
        this.buttonOpacity = opacity;
        this.sprintRadius = sprintRadius;
        this.syncMobileControlsUI();
        this.saveSettings();
        this.closeHudEditorBackToMenu();
      },
      onEditorCancel: () => {
        this.closeHudEditorBackToMenu();
      },
    });

    this.gyro = new GyroController(
      (dx, dy) => this.player.applyLookDelta(dx, dy),
      () =>
        this.isLocked &&
        !this.player.dead &&
        this.phase === 'playing' &&
        (this.gyroMode === 'always' || (this.gyroMode === 'ads' && this.weapons.isScoped()))
    );

    this.buildWeaponSlotsHud();
    this.loadSettings();
    this.applyLoadout();
    this.syncMapButtons();
    this.bindEvents();
    this.renderAccountUI(this.accountManager.account);
    this.updateScoreboard();
    this.syncLobbyVisualMode();
    this.initMobileFullscreen();
    void this.bootstrapAccount();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private getWeaponSilhouetteSvg(id: WeaponId): string {
    switch (id) {
      case 'rifle':
        return '<svg class="w-slot-icon" viewBox="0 0 48 20" aria-hidden="true"><path fill="currentColor" d="M2 11h6l2-3h18l2-2h4v2h11v2H34v2h-7l-2 6h-4l1-6h-6l-2 4h-3l1-4H4l-2 2z"/></svg>';
      case 'shotgun':
        return '<svg class="w-slot-icon" viewBox="0 0 48 20" aria-hidden="true"><path fill="currentColor" d="M2 13l4-4h39v2.8H26v1.6h-7v-1.6h-5l-4 4.2H4z"/><rect x="21" y="11" width="9" height="2.4" rx="1" fill="currentColor" opacity="0.65"/></svg>';
      case 'sniper':
        return '<svg class="w-slot-icon" viewBox="0 0 48 20" aria-hidden="true"><path fill="currentColor" d="M2 12l5-3h10V6.5h12V9h17v1.8H30v1.8h-9l-2 4.4h-3.2l1-4.4H9l-3 3.4H2z"/><rect x="17" y="4.8" width="12" height="2" rx="1" fill="currentColor"/></svg>';
      case 'pistol':
        return '<svg class="w-slot-icon" viewBox="0 0 48 20" aria-hidden="true"><path fill="currentColor" d="M12 5h22v4.8H22.5l-2.6 8.2h-4.4l2.1-8.2H12z"/><rect x="22" y="9.8" width="5" height="2" rx="1" fill="currentColor" opacity="0.7"/></svg>';
      case 'katana':
        return '<svg class="w-slot-icon" viewBox="0 0 48 20" aria-hidden="true"><path fill="currentColor" d="M6 15.5l10-3.2L17.5 14l-10 3.3z"/><rect x="16.5" y="9" width="2.6" height="8" rx="1" transform="rotate(-18 17.8 13)" fill="currentColor"/><path fill="currentColor" d="M19 10.6L43 3.5l1.5 1.1L20 13z"/></svg>';
      case 'grenade':
        return '<svg class="w-slot-icon" viewBox="0 0 48 20" aria-hidden="true"><rect x="21" y="2.5" width="6" height="3" rx="1" fill="currentColor"/><circle cx="29" cy="4.2" r="2.2" fill="none" stroke="currentColor" stroke-width="1.4"/><ellipse cx="24" cy="12" rx="6.2" ry="6.6" fill="currentColor"/><path d="M18.5 10h11M18.5 14h11" stroke="rgba(10,15,28,0.65)" stroke-width="1.2"/></svg>';
    }
  }

  private buildWeaponSlotsHud(): void {
    this.refs.weaponSlots.innerHTML = '';
    for (const id of WEAPON_ORDER) {
      const def = WEAPONS[id];
      const root = document.createElement('div');
      root.className = 'w-slot';

      const keyEl = document.createElement('div');
      keyEl.className = 'w-slot-key';
      keyEl.textContent = String(def.slot);

      const iconWrap = document.createElement('div');
      iconWrap.className = 'w-slot-svg-wrap';
      iconWrap.innerHTML = this.getWeaponSilhouetteSvg(id);

      const nameEl = document.createElement('div');
      nameEl.className = 'w-slot-name';
      nameEl.textContent = def.shortName;

      const ammoEl = document.createElement('div');
      ammoEl.className = 'w-slot-ammo';
      ammoEl.textContent = def.kind === 'melee' ? '∞' : String(def.magSize);

      root.append(keyEl, iconWrap, nameEl, ammoEl);
      root.addEventListener('pointerdown', (e) => {
        if (this.touch.isEditing()) return;
        e.preventDefault();
        e.stopPropagation();
        this.audio.unlock();
        this.weapons.switchWeapon(id);
      });
      this.refs.weaponSlots.appendChild(root);
      this.slotEls[id] = { root, ammo: ammoEl, key: keyEl };
    }
  }

  private applyLoadout(): void {
    let list: WeaponId[];
    if (this.loadoutMode === 'classic') {
      list = [this.primaryWeapon, 'pistol', 'katana', 'grenade'];
    } else {
      // Put chosen primary first so player spawns holding it
      const rest = WEAPON_ORDER.filter((id) => id !== this.primaryWeapon);
      list = [this.primaryWeapon, ...rest];
    }
    this.weapons.setLoadout(list);

    // Sync HUD slot visibility, order & key labels
    for (const id of WEAPON_ORDER) {
      const idx = list.indexOf(id);
      const slot = this.slotEls[id];
      if (idx === -1) {
        slot.root.classList.add('hidden');
      } else {
        slot.root.classList.remove('hidden');
        slot.key.textContent = String(idx + 1);
        slot.root.style.order = String(idx);
      }
    }

    // Sync UI active states
    this.refs.modeToggle.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === this.loadoutMode);
    });
    this.refs.primarySelector.querySelectorAll<HTMLButtonElement>('.prim-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.prim === this.primaryWeapon);
    });
    this.updateSummaryBar();
    this.syncLobbyVisualMode();
  }

  private updateSummaryBar(): void {
    this.refs.sumMap.textContent = MAP_NAMES[this.currentMapId];
    this.refs.sumMode.textContent = this.loadoutMode === 'classic' ? '4 TA QUROL' : '6 TA QUROL';
    this.refs.sumPrimary.textContent = WEAPONS[this.primaryWeapon].shortName;
  }

  private syncLobbyVisualMode(): void {
    const isMenu = this.phase === 'menu';
    document.body.classList.toggle('pubg-lobby', isMenu);
    this.refs.gameModeTabs.classList.toggle(
      'hidden',
      !isMenu && this.gameMode === 'online' && Boolean(this.net.roomCode)
    );
    const activeTab =
      this.refs.menuNav.querySelector<HTMLButtonElement>('.menu-tab.active')?.dataset.tab ?? 'play';
    const drawerOpen = isMenu && activeTab !== 'play';
    document.body.classList.toggle('lobby-drawer-open', drawerOpen);
    const panel = this.refs.overlay.querySelector('.panel');
    panel?.classList.toggle('drawer-open', drawerOpen);

    if (drawerOpen) {
      const titles: Record<string, string> = {
        loadout: 'XARITA & QUROL',
        settings: 'SOZLAMALAR',
        controls: 'BOSHQARUV',
      };
      this.refs.modalTitle.textContent = titles[activeTab] ?? 'MENYU';
    }

    this.lobbyStage.group.visible = isMenu;
    this.trainingRange.setVisible(!isMenu && this.gameMode === 'training' && this.trainingTargetsEnabled);
    if (isMenu) {
      this.weapons.setViewVisible(false);
      const mateCount =
        this.gameMode === 'online'
          ? this.roomPlayers.filter((p) => p.slot !== this.net.slot && p.team === this.myTeam).length
          : 0;
      // Local squad always renders in ally blue in the lobby stage
      this.lobbyStage.setState(0, mateCount, this.primaryWeapon);
    }
  }

  private switchMenuTab(tab: string): void {
    this.refs.menuNav.querySelectorAll<HTMLButtonElement>('.menu-tab').forEach((btn) => {
      const isCurrent = btn.dataset.tab === tab;
      btn.classList.toggle('active', isCurrent);
      if (isCurrent) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    this.refs.overlay.querySelectorAll<HTMLElement>('.tab-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.dataset.pane === tab);
    });
    this.syncLobbyVisualMode();
  }

  private loadSettings(): void {
    const s = readStoredSettings();
    this.loadoutMode = s.mode;
    this.primaryWeapon = s.primary;
    this.bot.difficulty = s.difficulty;
    this.touchPref = s.touchMode;
    this.touchLookSens = s.touchLookSens;
    this.sprintRadius = s.sprintRadius;
    this.buttonSize = s.buttonSize;
    this.buttonOpacity = s.buttonOpacity;
    this.joySize = s.joySize;
    this.leftHanded = s.leftHanded;
    this.gyroMode = s.gyroMode;
    this.gyroSens = s.gyroSens;
    this.hudLayout = cloneHudLayout(s.hudLayout);
    this.syncTouchModeButtons();
    this.syncMobileControlsUI();
    this.syncGyroUI();
    if (this.gyroMode !== 'off') this.gyro.start();
    this.syncDifficultyButtons();
    if (s.mapId !== this.currentMapId) {
      this.switchMap(s.mapId, false);
    }
    this.applySensitivity(s.sens);
    this.applyAdsSensitivity(s.adsSens);
    this.applyVolume(s.volume);
    this.applyFov(s.fov);
  }

  private saveSettings(): void {
    writeStoredSettings({
      sens: Number(this.refs.sensSlider.value),
      adsSens: Number(this.refs.adsSensSlider.value),
      volume: Number(this.refs.volSlider.value),
      fov: Number(this.refs.fovSlider.value),
      mode: this.loadoutMode,
      primary: this.primaryWeapon,
      mapId: this.currentMapId,
      difficulty: this.bot.difficulty,
      touchMode: this.touchPref,
      touchLookSens: this.touchLookSens,
      sprintRadius: this.sprintRadius,
      buttonSize: this.buttonSize,
      buttonOpacity: this.buttonOpacity,
      joySize: this.joySize,
      leftHanded: this.leftHanded,
      gyroMode: this.gyroMode,
      gyroSens: this.gyroSens,
      hudLayout: this.hudLayout,
    });
  }

  private syncMobileControlsUI(): void {
    this.refs.touchSensSlider.value = this.touchLookSens.toFixed(2);
    this.refs.touchSensValue.textContent = `${this.touchLookSens.toFixed(2)}x`;
    this.refs.sprintRadiusSlider.value = this.sprintRadius.toFixed(2);
    this.refs.sprintRadiusValue.textContent = `${Math.round(this.sprintRadius * 100)}%`;
    this.refs.btnSizeSlider.value = this.buttonSize.toFixed(2);
    this.refs.btnSizeValue.textContent = `${Math.round(this.buttonSize * 100)}%`;
    this.refs.joySizeSlider.value = this.joySize.toFixed(2);
    this.refs.joySizeValue.textContent = `${Math.round(this.joySize * 100)}%`;
    this.refs.btnOpacitySlider.value = this.buttonOpacity.toFixed(2);
    this.refs.btnOpacityValue.textContent = `${Math.round(this.buttonOpacity * 100)}%`;
    this.refs.leftHandBtn.textContent = this.leftHanded ? 'YOQILGAN' : "O'CHIRILGAN";
    this.refs.leftHandBtn.classList.toggle('active', this.leftHanded);
    this.touch.configure({
      layout: this.hudLayout,
      buttonSize: this.buttonSize,
      buttonOpacity: this.buttonOpacity,
      joySize: this.joySize,
      sprintRadius: this.sprintRadius,
      leftHanded: this.leftHanded,
      lookSensMult: this.touchLookSens,
    });
  }

  private syncGyroUI(): void {
    this.gyro.mode = this.gyroMode;
    this.gyro.sensitivity = this.gyroSens;
    this.refs.gyroSensSlider.value = this.gyroSens.toFixed(2);
    this.refs.gyroSensValue.textContent = `${this.gyroSens.toFixed(2)}x`;
    this.refs.gyroModeToggle.querySelectorAll<HTMLButtonElement>('.tm-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.gmMode === this.gyroMode);
    });
  }

  private openHudEditor(): void {
    this.refs.overlay.classList.add('hidden');
    this.refs.hud.classList.remove('hidden');
    this.refs.worldUi.classList.add('hidden');
    this.refs.pauseBtn.classList.remove('hidden');
    document.body.classList.add('touch-active');
    this.touch.configure({
      layout: this.hudLayout,
      buttonSize: this.buttonSize,
      buttonOpacity: this.buttonOpacity,
      joySize: this.joySize,
      sprintRadius: this.sprintRadius,
      leftHanded: this.leftHanded,
      lookSensMult: this.touchLookSens,
    });
    this.touch.enterEditor();
  }

  private closeHudEditorBackToMenu(): void {
    this.touch.setVisible(false);
    document.body.classList.remove('touch-active');
    this.touch.clearHudElementStyles();
    this.refs.hud.classList.add('hidden');
    this.refs.worldUi.classList.add('hidden');
    this.refs.overlay.classList.remove('hidden');
    this.switchMenuTab('settings');
  }

  private useTouch(): boolean {
    return this.touchPref === 'on' || (this.touchPref === 'auto' && this.isTouchHardware);
  }

  private syncTouchModeButtons(): void {
    this.refs.touchModeToggle.querySelectorAll<HTMLButtonElement>('.tm-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tm === this.touchPref);
    });
  }

  private syncDifficultyButtons(): void {
    this.refs.diffSelector.querySelectorAll<HTMLButtonElement>('.diff-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.diff === this.bot.difficulty);
    });
    if (this.gameMode === 'bot') {
      this.refs.diffLabel.textContent = DIFFICULTIES[this.bot.difficulty].label;
    }
  }

  private detectInitialQualityTier(): QualityTier {
    if (!this.isTouchHardware) return 'high';
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      this.gpuShortName = gpu
        .replace(/^ANGLE\s*\((?:[^,]+,\s*)?/i, '')
        .replace(/\)\s*$/, '')
        .slice(0, 26) || 'unknown';
      // Older mobile GPUs (e.g. Galaxy S10+ Mali-G76 / Adreno 640) start smooth in balanced mode
      if (
        /Mali-G(31|51|52|57|71|72|76)|Mali-T|Adreno.*(3\d\d|4\d\d|5\d\d|61\d|62\d|63\d|640)|PowerVR|Apple A(9|10|11|12)\b/i.test(
          gpu
        )
      ) {
        return 'balanced';
      }
    } catch {
      // Ignore restricted WebGL debug extensions; adaptive FPS tuner handles fallback
    }
    return 'high';
  }

  private getTargetPixelRatio(): number {
    const raw = window.devicePixelRatio || 1;
    if (!this.isTouchHardware) return Math.min(raw, 2);
    if (this.qualityTier === 'high') return Math.min(raw, 2.0);
    if (this.qualityTier === 'balanced') return Math.min(raw, 1.5);
    return Math.min(raw, 1.15);
  }

  private applyQualityTier(tier: QualityTier): void {
    this.qualityTier = tier;
    this.perfSampleFrames = 0;
    this.perfSampleTime = 0;
    this.perfWarmupTimer = 1.6;

    const vp = this.getViewportSize();
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(vp.w, vp.h);

    // Shadow tuning: desktop 2048 live; mobile high 1024 live; balanced 1024 static baked once; low off
    const targetShadowSize = !this.isTouchHardware ? 2048 : tier === 'low' ? 0 : 1024;
    if (tier === 'low') {
      this.renderer.shadowMap.enabled = false;
      this.renderer.shadowMap.autoUpdate = false;
    } else if (tier === 'balanced') {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;
    } else {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.shadowMap.autoUpdate = true;
    }

    if (targetShadowSize > 0 && this.sunLight.shadow.mapSize.x !== targetShadowSize) {
      this.sunLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.renderer.shadowMap.needsUpdate = true;
    } else if (targetShadowSize === 0 && this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }

    // Keep crisp visuals on balanced tier (static shadows + PMREM + rim light stay ON!)
    this.rimLight.visible = tier !== 'low';
    this.ambientMotes.visible = tier === 'high';
    const a = this.arena.atmosphere;
    this.hemiLight.intensity =
      tier === 'high'
        ? a.hemiIntensity
        : tier === 'balanced'
          ? a.hemiIntensity + 0.08
          : a.hemiIntensity + 0.28;
    this.scene.environment = tier === 'low' ? null : (this.envRT?.texture ?? null);

    // Avoid frozen ghost shadows under moving characters in static-shadow mode
    const actorShadows = tier === 'high';
    const setActorShadow = (obj: THREE.Object3D) => {
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = actorShadows;
        }
      });
    };
    setActorShadow(this.bot.group);
    for (const rp of this.remotePlayers.values()) setActorShadow(rp.group);

    this.applyArenaMaterialQuality(tier);
  }

  private applyArenaMaterialQuality(tier: QualityTier): void {
    const aniso = !this.isTouchHardware ? 8 : tier === 'high' ? 4 : tier === 'balanced' ? 2 : 1;
    const enableBump = tier === 'high';
    this.arena.group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if (!std || !std.isMeshStandardMaterial) continue;
        if (!('__origBumpSaved' in std.userData)) {
          std.userData.__origBumpSaved = true;
          std.userData.__origBumpMap = std.bumpMap;
          std.userData.__origBumpScale = std.bumpScale;
        }
        const nextBump = enableBump ? (std.userData.__origBumpMap as THREE.Texture | null) : null;
        if (std.bumpMap !== nextBump) {
          std.bumpMap = nextBump;
          std.bumpScale = (std.userData.__origBumpScale as number) ?? 0.04;
          std.needsUpdate = true;
        }
        if (std.map && std.map.anisotropy !== aniso) {
          std.map.anisotropy = aniso;
          std.map.needsUpdate = true;
        }
        if (std.bumpMap && std.bumpMap.anisotropy !== aniso) {
          std.bumpMap.anisotropy = aniso;
          std.bumpMap.needsUpdate = true;
        }
      }
    });
  }

  private applyAtmosphere(arena: ArenaData): void {
    const a = arena.atmosphere;
    this.scene.fog = new THREE.Fog(a.fogColor, a.fogNear, a.fogFar);
    const oldMap = this.skyMat.map;
    const skyTex = createSkyTexture(a.skyTop, a.skyMid, a.skyHorizon, a.skyHaze, a.groundBounce);
    this.skyMat.map = skyTex;
    this.skyMat.needsUpdate = true;
    oldMap?.dispose();

    // Bake lightweight PBR environment reflections from active map sky (disabled on low tier or unsupported WebKit)
    if (this.qualityTier !== 'low' && this.pmrem) {
      try {
        const envScene = new THREE.Scene();
        const envGeo = new THREE.SphereGeometry(20, 20, 12);
        const envMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide });
        envScene.add(new THREE.Mesh(envGeo, envMat));
        const nextEnv = this.pmrem.fromScene(envScene, 0.02);
        this.envRT?.dispose();
        this.envRT = nextEnv;
        this.scene.environment = nextEnv.texture;
        envGeo.dispose();
        envMat.dispose();
      } catch {
        this.scene.environment = null;
      }
    } else {
      this.scene.environment = null;
    }

    this.hemiLight.color.setHex(a.hemiSky);
    this.hemiLight.groundColor.setHex(a.hemiGround);
    this.hemiLight.intensity =
      this.qualityTier === 'high'
        ? a.hemiIntensity
        : this.qualityTier === 'balanced'
          ? a.hemiIntensity + 0.16
          : a.hemiIntensity + 0.34;

    this.sunLight.color.setHex(a.sunColor);
    this.sunLight.intensity = a.sunIntensity;
    this.sunLight.position.set(a.sunPos[0], a.sunPos[1], a.sunPos[2]);

    this.rimLight.color.setHex(a.hemiSky);
    this.rimLight.position.set(-a.sunPos[0] * 0.85, 24, -a.sunPos[2] * 0.85);
    (this.ambientMotes.material as THREE.PointsMaterial).color.setHex(a.sunColor);
  }

  private syncMapButtons(): void {
    this.refs.mapBadge.textContent = MAP_NAMES[this.currentMapId];
    this.refs.mapSelector.querySelectorAll<HTMLButtonElement>('.map-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.map === this.currentMapId);
    });
    this.updateSummaryBar();
    this.syncLobbyVisualMode();
  }

  private switchMap(id: MapId, save = true): void {
    if (id === this.currentMapId && this.arena.id === id) return;
    this.currentMapId = id;
    this.scene.remove(this.arena.group);

    this.arena = buildMap(id);
    this.scene.add(this.arena.group);
    this.applyAtmosphere(this.arena);
    this.applyQualityTier(this.qualityTier);

    this.player.setArena(this.arena);
    this.bot.setArena(this.arena);
    this.trainingRange.placeForArena(this.arena);
    for (const rp of this.remotePlayers.values()) rp.setArena(this.arena);
    for (const ob of this.onlineBots.values()) ob.setArena(this.arena);
    this.weapons.setArena(this.arena);
    if (this.gameMode === 'training') {
      this.weapons.setTargets(this.trainingTargetsEnabled ? this.trainingRange.targets : []);
    }
    this.radar.setArena(this.arena);

    this.player.respawn(this.getSpawnForSlot(this.gameMode === 'online' ? this.net.slot : 0));
    this.bot.reset(this.arena.botSpawn);
    for (const [slot, rp] of this.remotePlayers.entries()) {
      rp.reset(this.getSpawnForSlot(slot));
    }
    for (const [slot, ob] of this.onlineBots.entries()) {
      ob.reset(this.getSpawnForSlot(slot));
    }
    this.effects.clear();
    this.syncMapButtons();
    if (save) this.saveSettings();
  }

  private applySensitivity(mult: number): void {
    this.player.sensitivity = BASE_SENSITIVITY * mult;
    this.refs.sensSlider.value = mult.toFixed(2);
    this.refs.sensValue.textContent = `${mult.toFixed(2)}x`;
  }

  private applyAdsSensitivity(mult: number): void {
    const clamped = Math.min(2.0, Math.max(0.2, mult));
    this.weapons.setAdsSensMult(clamped);
    const valStr = clamped.toFixed(2);
    const pctStr = `${Math.round(clamped * 100)}%`;
    this.refs.adsSensSlider.value = valStr;
    this.refs.adsSensValue.textContent = pctStr;
    this.refs.mobileAdsSensSlider.value = valStr;
    this.refs.mobileAdsSensValue.textContent = pctStr;
  }

  private applyVolume(vol: number): void {
    this.audio.volume = vol;
    this.refs.volSlider.value = vol.toFixed(2);
    this.refs.volValue.textContent = `${Math.round(vol * 100)}%`;
  }

  private applyFov(fov: number): void {
    this.player.baseFov = fov;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.weapons.refreshScopedSensitivity();
    this.refs.fovSlider.value = String(Math.round(fov));
    this.refs.fovValue.textContent = `${Math.round(fov)}°`;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.addEventListener('resize', this.onResize);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', this.onFullscreenChange);
    this.refs.playBtn.addEventListener('click', this.onPlayClick);
    this.refs.restartBtn.addEventListener('click', this.onRestartClick);
    this.refs.lobbyBtn.addEventListener('click', this.onLobbyClick);

    // Primary navigation tabs + modal close button / backdrop / Escape
    this.refs.menuNav.querySelectorAll<HTMLButtonElement>('.menu-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.tab) this.switchMenuTab(btn.dataset.tab);
      });
    });
    this.refs.modalCloseBtn.addEventListener('click', () => this.switchMenuTab('play'));
    this.refs.overlay.addEventListener('click', (e) => {
      if (e.target === this.refs.overlay && document.body.classList.contains('lobby-drawer-open')) {
        this.switchMenuTab('play');
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.phase === 'menu' && document.body.classList.contains('lobby-drawer-open')) {
        this.switchMenuTab('play');
      }
    });

    window.addEventListener('keydown', this.onGlobalKeyDown, { capture: true });
    window.addEventListener('keyup', this.onGlobalKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    window.addEventListener('mousedown', this.onSpectateMouseDown);

    // Mobile tap top scoreboard to view online kills/deaths table
    this.refs.touch.scoreboard.addEventListener('pointerdown', (e) => {
      if (this.touch.isEditing()) return;
      if (this.gameMode !== 'online' || !this.onlineMatchActive || this.phase === 'menu') return;
      e.preventDefault();
      e.stopPropagation();
      this.tabBoardToggled = !this.tabBoardToggled;
      this.syncTabScoreboardVisibility();
    });
    this.refs.tabScoreboard.addEventListener('pointerdown', () => {
      if (!this.tabBoardToggled) return;
      this.tabBoardToggled = false;
      this.syncTabScoreboardVisibility();
    });

    // Mobile left / right teammate spectator switcher buttons
    this.refs.spectatePrevBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cycleSpectateTarget(-1);
    });
    this.refs.spectateNextBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cycleSpectateTarget(1);
    });

    // Settings sub-tabs (UMUMIY | MOBIL | GIROSKOP)
    this.refs.settingsSubnav.querySelectorAll<HTMLButtonElement>('.s-subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = btn.dataset.sub;
        if (!sub) return;
        this.refs.settingsSubnav.querySelectorAll<HTMLButtonElement>('.s-subtab').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        this.refs.overlay.querySelectorAll<HTMLElement>('.settings-subpane').forEach((pane) => {
          pane.classList.toggle('active', pane.dataset.subpane === sub);
        });
      });
    });

    // Settings sliders
    this.refs.sensSlider.addEventListener('input', () => {
      this.applySensitivity(Number(this.refs.sensSlider.value));
      this.saveSettings();
    });
    this.refs.adsSensSlider.addEventListener('input', () => {
      this.applyAdsSensitivity(Number(this.refs.adsSensSlider.value));
      this.saveSettings();
    });
    this.refs.volSlider.addEventListener('input', () => {
      this.applyVolume(Number(this.refs.volSlider.value));
      this.saveSettings();
    });
    this.refs.fovSlider.addEventListener('input', () => {
      this.applyFov(Number(this.refs.fovSlider.value));
      this.saveSettings();
    });
    this.refs.resetSettingsBtn.addEventListener('click', () => {
      this.applySensitivity(DEFAULT_SETTINGS.sens);
      this.applyAdsSensitivity(DEFAULT_SETTINGS.adsSens);
      this.applyVolume(DEFAULT_SETTINGS.volume);
      this.applyFov(DEFAULT_SETTINGS.fov);
      this.touchPref = DEFAULT_SETTINGS.touchMode;
      this.touchLookSens = DEFAULT_SETTINGS.touchLookSens;
      this.sprintRadius = DEFAULT_SETTINGS.sprintRadius;
      this.buttonSize = DEFAULT_SETTINGS.buttonSize;
      this.buttonOpacity = DEFAULT_SETTINGS.buttonOpacity;
      this.joySize = DEFAULT_SETTINGS.joySize;
      this.leftHanded = DEFAULT_SETTINGS.leftHanded;
      this.gyroMode = DEFAULT_SETTINGS.gyroMode;
      this.gyroSens = DEFAULT_SETTINGS.gyroSens;
      this.hudLayout = getDefaultHudLayout(false);
      this.syncTouchModeButtons();
      this.syncMobileControlsUI();
      this.syncGyroUI();
      this.gyro.stop();
      this.saveSettings();
    });

    this.refs.touchSensSlider.addEventListener('input', () => {
      this.touchLookSens = Number(this.refs.touchSensSlider.value);
      this.syncMobileControlsUI();
      this.saveSettings();
    });
    this.refs.mobileAdsSensSlider.addEventListener('input', () => {
      this.applyAdsSensitivity(Number(this.refs.mobileAdsSensSlider.value));
      this.saveSettings();
    });
    this.refs.sprintRadiusSlider.addEventListener('input', () => {
      this.sprintRadius = Number(this.refs.sprintRadiusSlider.value);
      this.syncMobileControlsUI();
      this.saveSettings();
    });
    this.refs.gyroSensSlider.addEventListener('input', () => {
      this.gyroSens = Number(this.refs.gyroSensSlider.value);
      this.syncGyroUI();
      this.saveSettings();
    });
    this.refs.gyroModeToggle.querySelectorAll<HTMLButtonElement>('.tm-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mode = btn.dataset.gmMode as GyroMode | undefined;
        if (mode !== 'off' && mode !== 'ads' && mode !== 'always') return;
        if (mode === 'off') {
          this.gyroMode = 'off';
          this.gyro.stop();
          this.refs.gyroStatus.className = 'gyro-status';
          this.refs.gyroStatus.textContent = "Giroskop o'chirildi.";
          this.syncGyroUI();
          this.saveSettings();
          return;
        }
        const perm = await this.gyro.ensurePermission();
        if (perm === 'granted') {
          this.gyroMode = mode;
          this.gyro.start();
          this.refs.gyroStatus.className = 'gyro-status ok';
          this.refs.gyroStatus.textContent =
            mode === 'ads'
              ? 'Giroskop yoqildi (faqat Scope ochilganda ishlaydi).'
              : 'Giroskop doimiy rejimda yoqildi!';
        } else if (perm === 'denied') {
          this.gyroMode = 'off';
          this.refs.gyroStatus.className = 'gyro-status err';
          this.refs.gyroStatus.textContent = "Giroskop ruxsati berilmadi. Brauzer sozlamalarini tekshiring.";
        } else {
          this.gyroMode = 'off';
          this.refs.gyroStatus.className = 'gyro-status err';
          this.refs.gyroStatus.textContent = 'Bu qurilmada giroskop sensori topilmadi.';
        }
        this.syncGyroUI();
        this.saveSettings();
      });
    });
    this.refs.btnSizeSlider.addEventListener('input', () => {
      this.buttonSize = Number(this.refs.btnSizeSlider.value);
      this.syncMobileControlsUI();
      this.saveSettings();
    });
    this.refs.joySizeSlider.addEventListener('input', () => {
      this.joySize = Number(this.refs.joySizeSlider.value);
      this.syncMobileControlsUI();
      this.saveSettings();
    });
    this.refs.btnOpacitySlider.addEventListener('input', () => {
      this.buttonOpacity = Number(this.refs.btnOpacitySlider.value);
      this.syncMobileControlsUI();
      this.saveSettings();
    });
    this.refs.leftHandBtn.addEventListener('click', () => {
      this.leftHanded = !this.leftHanded;
      this.hudLayout = mirrorHudLayout(this.hudLayout);
      this.syncMobileControlsUI();
      this.saveSettings();
    });
    this.refs.openHudEditorBtn.addEventListener('click', () => {
      this.openHudEditor();
    });

    this.refs.touchModeToggle.querySelectorAll<HTMLButtonElement>('.tm-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tm = btn.dataset.tm;
        if (tm === 'auto' || tm === 'on' || tm === 'off') {
          this.touchPref = tm;
          this.syncTouchModeButtons();
          this.saveSettings();
        }
      });
    });

    this.refs.pauseBtn.addEventListener('pointerdown', (e) => {
      if (this.touch.isEditing()) return;
      e.preventDefault();
      e.stopPropagation();
      this.exitPlaySession();
    });

    this.refs.fpsCounter.addEventListener('pointerdown', (e) => {
      if (this.touch.isEditing()) return;
      e.preventDefault();
      e.stopPropagation();
      this.diagOpen = !this.diagOpen;
      this.refs.perfDiag.classList.toggle('hidden', !this.diagOpen);
    });

    window.addEventListener('pointerdown', (e) => {
      if (
        this.phase !== 'menu' ||
        this.isLocked ||
        document.body.classList.contains('lobby-drawer-open') ||
        this.refs.authDialog.open ||
        this.refs.profileDialog.open ||
        this.refs.friendsDialog.open
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'button, input, label, select, dialog, .account-bar, .mp-card, .mp-room-pill, .menu-nav, .game-mode-tabs, .field-group, .summary-bar, .settings-box, .loadout-box, .controls-grid, .panel.drawer-open'
        )
      ) {
        return;
      }
      this.lobbyStage.onDragStart(e.clientX);
    });
    window.addEventListener('pointermove', (e) => {
      if (this.phase === 'menu') this.lobbyStage.onDragMove(e.clientX);
    });
    window.addEventListener('pointerup', () => this.lobbyStage.onDragEnd());
    window.addEventListener('pointercancel', () => this.lobbyStage.onDragEnd());

    // Runtime fallback: touch promotion + re-lock landscape fullscreen after phone unlock
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch' && !this.isTouchHardware) {
          this.isTouchHardware = true;
          if (this.isLocked && this.useTouch()) {
            this.activateTouchUi();
          }
        }
      },
      { passive: true }
    );

    // Tap-to-enter / tap-to-resume overlay: 'click' carries real user activation for fullscreen API
    this.refs.resumeLandscape.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.audio.unlock();
      if (this.isIOS && !this.isFullscreenSupported()) {
        this.iosPortraitDismissed = true;
        this.hideRelockPrompt();
        window.scrollTo(0, 0);
        this.onResize();
        return;
      }
      this.hideRelockPrompt();
      void this.requestLandscapeFullscreen();
    });

    // Global capture backup: any tap in portrait or after relock immediately enters fullscreen + landscape
    const relockOnGesture = () => {
      if (!this.refs.resumeLandscape.classList.contains('hidden')) return;
      if (!this.useTouch() || this.touch.isEditing() || !this.isFullscreenSupported()) return;
      if (this.isFullscreenActive()) return;
      const isPortrait = window.innerHeight > window.innerWidth;
      if (this.needsOrientationRelock || isPortrait) {
        this.hideRelockPrompt();
        void this.requestLandscapeFullscreen();
      }
    };
    window.addEventListener('click', relockOnGesture, { capture: true, passive: true });
    window.addEventListener('touchend', relockOnGesture, { capture: true, passive: true });

    // Keep landscape locked if orientation flips while fullscreen (in Lobby AND in-game)
    screen.orientation?.addEventListener?.('change', () => {
      if (this.useTouch() && this.isFullscreenActive()) {
        this.tryLockLandscapeOnly();
      }
      setTimeout(this.onResize, 80);
    });

    this.refs.modeToggle.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.loadoutMode = (btn.dataset.mode === 'classic' ? 'classic' : 'all');
        this.applyLoadout();
        this.saveSettings();
      });
    });
    this.refs.primarySelector.querySelectorAll<HTMLButtonElement>('.prim-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.prim;
        if (p === 'rifle' || p === 'shotgun' || p === 'sniper') {
          this.primaryWeapon = p;
          this.applyLoadout();
          this.saveSettings();
        }
      });
    });

    const diffBtns = this.refs.diffSelector.querySelectorAll<HTMLButtonElement>('.diff-btn');
    diffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = (btn.dataset.diff ?? 'medium') as Difficulty;
        this.bot.difficulty = diff;
        this.syncDifficultyButtons();
        this.saveSettings();
      });
    });

    // Map selector buttons (in online rooms: host only, and only before start / after match end!)
    this.refs.mapSelector.querySelectorAll<HTMLButtonElement>('.map-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!this.canChangeMapNow()) return;
        const m = btn.dataset.map;
        if (!isValidMapId(m)) return;
        this.switchMap(m);
        if (this.gameMode === 'online' && this.net.roomCode) {
          this.net.send({ type: 'set_map', mapId: m });
        } else if (this.phase !== 'menu') {
          if (this.gameMode === 'training') this.startTrainingSession();
          else this.startNewMatch();
        }
      });
    });

    // Mode tabs: VS BOT vs TRAINING (bot-free) vs ONLINE 3V3
    const gmtBtns = this.refs.gameModeTabs.querySelectorAll<HTMLButtonElement>('.gmt-btn');
    gmtBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const gm = btn.dataset.gm;
        const mode = gm === 'online' ? 'online' : gm === 'training' ? 'training' : 'bot';
        this.switchGameMode(mode);
      });
    });

    // Training range shooting targets toggle (ON = 4 aim targets, OFF = empty free-roam map)
    this.refs.trainingTargetsBtn.addEventListener('click', () => {
      this.trainingTargetsEnabled = !this.trainingTargetsEnabled;
      this.refs.trainingTargetsBtn.classList.toggle('active', this.trainingTargetsEnabled);
      this.refs.trainingTargetsBtn.textContent = this.trainingTargetsEnabled
        ? 'NISHONLAR (4 TA): YOQILGAN'
        : "NISHONLAR: O'CHIRILGAN";
      if (this.gameMode === 'training') {
        this.trainingRange.setVisible(this.phase !== 'menu' && this.trainingTargetsEnabled);
        this.weapons.setTargets(this.trainingTargetsEnabled ? this.trainingRange.targets : []);
      }
    });

    // Lobby open / password toggle & password input sanitization (max 4 alphanumeric chars)
    const sanitizePass = (input: HTMLInputElement) => {
      input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    };
    this.refs.mpCreatePass.addEventListener('input', () => sanitizePass(this.refs.mpCreatePass));
    this.refs.mpJoinPass.addEventListener('input', () => sanitizePass(this.refs.mpJoinPass));
    this.refs.roomCodeInput.addEventListener('input', () => sanitizePass(this.refs.roomCodeInput));

    this.refs.mpTypeToggle.querySelectorAll<HTMLButtonElement>('.mp-type-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.lobbyIsPrivate = btn.dataset.lobby === 'private';
        this.refs.mpTypeToggle.querySelectorAll<HTMLButtonElement>('.mp-type-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        this.refs.mpCreatePass.classList.toggle('hidden', !this.lobbyIsPrivate);
        if (this.lobbyIsPrivate) this.refs.mpCreatePass.focus();
      });
    });

    // Multiplayer Lobby buttons
    this.refs.mpQuickBtn.addEventListener('click', () => void this.joinOnlineAction('quick_match'));
    this.refs.mpCreateBtn.addEventListener('click', () => void this.joinOnlineAction('create_room'));
    this.refs.mpJoinBtn.addEventListener('click', () => {
      const code = this.refs.roomCodeInput.value.trim().toUpperCase();
      const summary = this.roomList.find((r) => r.code === code);
      if (summary?.locked) {
        this.openPasswordPrompt(code);
      } else {
        void this.joinOnlineAction('join_room', code);
      }
    });
    this.refs.mpPassSubmit.addEventListener('click', () => {
      if (!this.pendingLockedRoomCode) return;
      const pass = this.refs.mpJoinPass.value.trim().toUpperCase();
      void this.joinOnlineAction('join_room', this.pendingLockedRoomCode, pass);
    });
    this.refs.mpPassCancel.addEventListener('click', () => {
      this.pendingLockedRoomCode = '';
      this.refs.mpJoinPass.value = '';
      this.refs.mpPassPrompt.classList.add('hidden');
    });
    this.refs.mpRefreshBtn.addEventListener('click', () => void this.refreshRoomList());
    this.refs.mpBackMenuBtn.addEventListener('click', () => this.switchGameMode('bot'));
    this.refs.playerNameInput.addEventListener('input', () => {
      const cleaned = sanitizeNicknameInput(this.refs.playerNameInput.value);
      if (this.refs.playerNameInput.value !== cleaned) {
        this.refs.playerNameInput.value = cleaned;
      }
      const ch = (cleaned[0] || 'S').toUpperCase();
      this.refs.mpLocalAvatar.textContent = ch;
    });
    this.refs.mpSwitchTeamBtn.addEventListener('click', () => {
      this.net.send({ type: 'switch_team' });
    });
    this.refs.mpStartBtn.addEventListener('click', () => {
      this.net.send({ type: 'start_match' });
    });
    this.refs.mpInviteBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.openFriendsDialog('list');
    });
    this.refs.mpBlueBotPlus.addEventListener('click', () => {
      this.net.send({ type: 'add_bot', team: 0 });
    });
    this.refs.mpBlueBotMinus.addEventListener('click', () => {
      this.net.send({ type: 'remove_bot', team: 0 });
    });
    this.refs.mpRedBotPlus.addEventListener('click', () => {
      this.net.send({ type: 'add_bot', team: 1 });
    });
    this.refs.mpRedBotMinus.addEventListener('click', () => {
      this.net.send({ type: 'remove_bot', team: 1 });
    });
    this.refs.mpBotDiffToggle.querySelectorAll<HTMLButtonElement>('.mp-bdiff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.bdiff;
        if (diff === 'easy' || diff === 'medium' || diff === 'hard') {
          this.onlineBotDifficulty = diff;
          this.updateBotControlsUI();
          this.net.send({ type: 'set_bot_difficulty', difficulty: diff });
        }
      });
    });
    this.refs.mpCopyBtn.addEventListener('click', () => {
      const code = this.net.roomCode;
      if (!code) return;
      void this.copyTextToClipboard(code).then((ok) => {
        this.refs.mpCopyBtn.textContent = ok ? 'OLINDI!' : 'XATO';
        setTimeout(() => {
          this.refs.mpCopyBtn.textContent = 'NUSXA';
        }, 1200);
      });
    });
    this.refs.mpRoomChatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.sendRoomChatFromInput(this.refs.mpRoomChatInput);
    });
    this.refs.hudChatBtn.addEventListener('pointerdown', (e) => {
      if (this.touch.isEditing()) return;
      e.preventDefault();
      e.stopPropagation();
      if (this.hudChatOpen) this.closeHudChat();
      else this.openHudChat();
    });
    this.refs.hudChatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.sendRoomChatFromInput(this.refs.hudChatInput);
      this.closeHudChat();
    });
    this.refs.mpLeaveBtn.addEventListener('click', () => {
      this.returnToLobby();
      this.refs.mpStatus.textContent = "Roomdan chiqdingiz — boshqa xonaga kiring yoki yangisini yarating!";
    });

    this.bindAccountEvents();
    this.bindFriendsEvents();
  }

  private bindAccountEvents(): void {
    // Open Profile or Auth dialog when clicking the lobby Account & Wallet bar
    this.refs.accountBar.addEventListener('click', () => {
      this.audio.unlock();
      if (this.accountManager.account) {
        this.openProfileDialog();
      } else {
        this.openAuthDialog(false);
      }
    });

    this.refs.authDialogClose.addEventListener('click', () => {
      if (this.accountManager.account) {
        this.refs.authDialog.close('close');
      }
    });

    this.refs.authDialog.addEventListener('cancel', (e) => {
      if (!this.accountManager.account) {
        e.preventDefault();
        this.setAuthStatus("Davom etish uchun Ghost yoki Google akkaunt bilan kiring.", 'error');
      }
    });

    this.refs.authDialog.addEventListener('close', () => {
      this.refs.authDialog.returnValue = '';
    });

    this.refs.profileDialogClose.addEventListener('click', () => {
      this.refs.profileDialog.close('close');
    });

    this.refs.profileDialog.addEventListener('close', () => {
      this.refs.profileDialog.returnValue = '';
      this.refs.profSignoutConfirm.classList.add('hidden');
    });

    // Progressive enhancement fallback for light-dismiss (<dialog closedby="any">) on Safari
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent, dialog: HTMLDialogElement) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const attachLightDismiss = (dialog: HTMLDialogElement, canDismiss: () => boolean) => {
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = canDismiss() && outside(e, dialog);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && canDismiss() && outside(e, dialog)) {
            dialog.close();
          }
          pressedOutside = false;
        });
      };
      attachLightDismiss(this.refs.profileDialog, () => true);
      attachLightDismiss(this.refs.authDialog, () => Boolean(this.accountManager.account));
      attachLightDismiss(this.refs.friendsDialog, () => true);
    }

    // Ghost Account form validation (A-Z, 0-9, _ only, max 12 chars)
    const validateGhostName = (): boolean => {
      const err = validateNickname(this.refs.ghostNameInput.value, true);
      if (!err) {
        this.refs.ghostNameInput.setCustomValidity('');
        this.refs.ghostNameInput.setAttribute('aria-invalid', 'false');
        return true;
      }
      this.refs.ghostNameInput.setCustomValidity(err);
      this.refs.ghostNameInput.setAttribute('aria-invalid', 'true');
      return false;
    };

    this.refs.ghostNameInput.addEventListener('input', () => {
      const raw = this.refs.ghostNameInput.value;
      const cleaned = sanitizeNicknameInput(raw);
      if (raw !== cleaned) {
        this.refs.ghostNameInput.value = cleaned;
        this.setAuthStatus("Faqat harflar (A-Z), sonlar (0-9) va pastga chiziqcha (_) ishlatish mumkin (max 12).", 'error');
      } else {
        this.setAuthStatus('');
      }
      this.refs.ghostNameInput.setCustomValidity('');
      this.refs.ghostNameInput.setAttribute('aria-invalid', 'false');
    });
    this.refs.ghostNameInput.addEventListener('blur', () => {
      if (this.refs.ghostNameInput.value.trim().length > 0) {
        validateGhostName();
      }
    });

    this.refs.ghostAuthForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!validateGhostName()) {
        this.setAuthStatus(this.refs.ghostNameInput.validationMessage, 'error');
        this.refs.ghostNameInput.focus();
        return;
      }
      void this.handleGhostSubmit();
    });

    this.refs.profCopyIdBtn.addEventListener('click', () => {
      const acc = this.accountManager.account;
      const code = acc?.playerCode || acc?.id || '';
      if (!code) return;
      void this.copyTextToClipboard(code).then((ok) => {
        this.refs.profCopyIdBtn.textContent = ok ? 'NUSXALANDI!' : 'XATO';
        this.setProfileStatus(ok ? `Unikal ID nusxalandi: ${code}` : "Nusxalab bo'lmadi", ok ? 'success' : 'error');
        setTimeout(() => {
          this.refs.profCopyIdBtn.textContent = 'NUSXALASH';
        }, 1400);
      });
    });

    this.refs.authGoogleFallbackBtn.addEventListener('click', () => {
      this.setAuthStatus(
        "Google kirishni yoqish uchun serverda GOOGLE_CLIENT_ID muhit o'zgaruvchisini kiriting (.env.example ga qarang).",
        'error'
      );
    });

    this.refs.profGoogleLinkFallback.addEventListener('click', () => {
      this.setProfileStatus(
        "Google'ga ulash uchun serverda GOOGLE_CLIENT_ID sozlanishi kerak (.env.example ga qarang).",
        'error'
      );
    });

    // Profile nickname form validation (A-Z, 0-9, _ only, 2-12 chars)
    const validateProfileName = (): boolean => {
      const err = validateNickname(this.refs.profileNameInput.value, false);
      if (!err) {
        this.refs.profileNameInput.setCustomValidity('');
        this.refs.profileNameInput.setAttribute('aria-invalid', 'false');
        return true;
      }
      this.refs.profileNameInput.setCustomValidity(err);
      this.refs.profileNameInput.setAttribute('aria-invalid', 'true');
      return false;
    };

    this.refs.profileNameInput.addEventListener('input', () => {
      const raw = this.refs.profileNameInput.value;
      const cleaned = sanitizeNicknameInput(raw);
      if (raw !== cleaned) {
        this.refs.profileNameInput.value = cleaned;
        this.setProfileStatus("Faqat harflar (A-Z), sonlar (0-9) va pastga chiziqcha (_) ishlatish mumkin (max 12).", 'error');
      } else {
        this.setProfileStatus('');
      }
      this.refs.profileNameInput.setCustomValidity('');
      this.refs.profileNameInput.setAttribute('aria-invalid', 'false');
    });
    this.refs.profileNameInput.addEventListener('blur', () => {
      validateProfileName();
    });

    this.refs.profileNameForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!validateProfileName()) {
        this.setProfileStatus(this.refs.profileNameInput.validationMessage, 'error');
        this.refs.profileNameInput.focus();
        return;
      }
      void this.handleProfileRename();
    });

    this.refs.profSwitchBtn.addEventListener('click', () => {
      this.refs.profileDialog.close('switch');
      this.openAuthDialog(true);
    });

    this.refs.profSignoutBtn.addEventListener('click', () => {
      const acc = this.accountManager.account;
      if (acc && acc.provider === 'ghost') {
        this.refs.profSignoutConfirm.classList.remove('hidden');
        this.refs.profSignoutConfirmNo.focus();
        return;
      }
      this.performSignOut();
    });

    this.refs.profSignoutConfirmNo.addEventListener('click', () => {
      this.refs.profSignoutConfirm.classList.add('hidden');
    });

    this.refs.profSignoutConfirmYes.addEventListener('click', () => {
      this.performSignOut();
    });
  }

  private async bootstrapAccount(): Promise<void> {
    const acc = await this.accountManager.bootstrap();
    this.net.setAuthToken(this.accountManager.token);
    this.renderAccountUI(acc);
    if (!acc) {
      this.openAuthDialog(false);
    } else if (!acc.localOnly && this.accountManager.token) {
      this.ensurePresenceConnected();
      if (acc.id !== this.lastFriendsAccountId) {
        this.lastFriendsAccountId = acc.id;
        void this.refreshFriends(true);
      }
    }
  }

  private handleAccountChanged(acc: PlayerAccount | null): void {
    this.net.setAuthToken(this.accountManager.token);
    this.renderAccountUI(acc);
    if (acc && !acc.localOnly && this.accountManager.token) {
      this.ensurePresenceConnected();
      if (acc.id !== this.lastFriendsAccountId) {
        this.lastFriendsAccountId = acc.id;
        void this.refreshFriends(true);
      }
    } else if (!acc) {
      this.lastFriendsAccountId = null;
      this.lastFriendsListSig = '';
      this.friendsData = { friends: [], incoming: [], outgoing: [] };
      this.pendingInvites = [];
      this.dmHistory.clear();
      this.dmUnreadByFriend.clear();
      this.inviteCooldownUntil.clear();
      this.activeDmFriend = null;
      this.hideInviteToast();
      this.hideReplyToast();
      this.updateFriendsBadges();
      this.renderFriendsUI();
    }
  }

  private async copyTextToClipboard(text: string): Promise<boolean> {
    if (!text) return false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    const prevFocus = document.activeElement as HTMLElement | null;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      ta.remove();
      prevFocus?.focus?.({ preventScroll: true });
    }
  }

  private computeCurrentActivity(): PlayerActivity {
    if (this.phase === 'menu') return 'lobby';
    if (this.gameMode === 'bot') return 'bot';
    if (this.gameMode === 'training') return 'training';
    return 'online_match';
  }

  private syncPresenceActivity(force = false): void {
    const next = this.computeCurrentActivity();
    if (!force && next === this.lastSentActivity) return;
    this.lastSentActivity = next;
    if (this.net.connected) {
      this.net.send({ type: 'presence_status', activity: next });
    }
  }

  private ensurePresenceConnected(): void {
    if (this.disposed || !this.accountManager.token || this.accountManager.account?.localOnly) return;
    if (this.net.connected) return;
    void this.net.connect().catch(() => {
      // Background presence reconnect is best-effort
    });
  }

  private bindFriendsEvents(): void {
    this.refs.friendsBtn.addEventListener('click', () => {
      this.audio.unlock();
      if (!this.accountManager.account) {
        this.openAuthDialog(false);
        return;
      }
      this.openFriendsDialog(
        this.pendingInvites.length > 0 || this.friendsData.incoming.length > 0 ? 'requests' : 'list'
      );
    });

    this.refs.friendsDialogClose.addEventListener('click', () => {
      this.refs.friendsDialog.close('close');
    });

    this.refs.friendsDialog.addEventListener('close', () => {
      this.refs.friendsDialog.returnValue = '';
      this.closeFriendDm(false);
    });

    this.refs.friendsTabs.querySelectorAll<HTMLButtonElement>('.f-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.ftab;
        if (tab === 'list' || tab === 'requests' || tab === 'search') {
          this.switchFriendsTab(tab);
        }
      });
    });

    this.refs.friendsSearchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.runPlayerSearch();
    });

    this.refs.friendsCopyIdBtn.addEventListener('click', () => {
      const acc = this.accountManager.account;
      const code = acc?.playerCode || acc?.id || '';
      if (!code) return;
      void this.copyTextToClipboard(code).then((ok) => {
        this.refs.friendsCopyIdBtn.textContent = ok ? 'NUSXALANDI!' : 'XATO';
        this.setFriendsStatus(ok ? `Unikal ID nusxalandi: ${code}` : "Nusxalab bo'lmadi", ok ? 'success' : 'error');
        setTimeout(() => {
          this.refs.friendsCopyIdBtn.textContent = 'ID NUSXALASH';
        }, 1400);
      });
    });

    this.refs.friendsDmBack.addEventListener('click', () => {
      this.closeFriendDm(true);
    });

    this.refs.friendsDmInvite.addEventListener('click', () => {
      if (this.activeDmFriend) {
        void this.inviteFriendToLobby(this.activeDmFriend);
      }
    });

    this.refs.friendsDmForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.sendActiveDm();
    });

    this.refs.inviteAcceptBtn.addEventListener('click', () => {
      if (this.activeToastInvite) {
        void this.acceptLobbyInvite(this.activeToastInvite);
      }
    });

    this.refs.inviteWaitBtn.addEventListener('click', () => {
      if (this.activeToastInvite) {
        this.replyWaitToInvite(this.activeToastInvite);
      }
    });

    this.refs.inviteDeclineBtn.addEventListener('click', () => {
      if (this.activeToastInvite) {
        this.declineLobbyInvite(this.activeToastInvite);
      }
    });

    this.refs.replyToastClose.addEventListener('click', () => {
      this.hideReplyToast();
    });
  }

  private setFriendsStatus(text: string, tone: '' | 'error' | 'success' = ''): void {
    this.refs.friendsStatus.textContent = text;
    this.refs.friendsStatus.className = `acc-status${tone ? ` ${tone}` : ''}`;
  }

  private openFriendsDialog(tab: 'list' | 'requests' | 'search' = 'list'): void {
    const acc = this.accountManager.account;
    if (!acc) {
      this.openAuthDialog(false);
      return;
    }
    this.refs.friendsMyId.textContent = acc.playerCode || '--------';
    this.refs.friendsMyName.textContent = acc.name;
    this.setFriendsStatus('');
    this.closeFriendDm(false);
    this.ensurePresenceConnected();
    if (!this.refs.friendsDialog.open) {
      this.refs.friendsDialog.showModal();
    }
    this.switchFriendsTab(tab);
    void this.refreshFriends(false);
  }

  private switchFriendsTab(tab: 'list' | 'requests' | 'search'): void {
    this.closeFriendDm(false);
    this.activeFriendsTab = tab;
    this.refs.friendsTabs.querySelectorAll<HTMLButtonElement>('.f-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.ftab === tab);
    });
    this.refs.friendsDialog.querySelectorAll<HTMLElement>('.f-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.dataset.fpane === tab);
    });
    if (tab === 'search') {
      void this.runPlayerSearch();
    } else {
      this.renderFriendsUI();
    }
  }

  private async refreshFriends(silent = false): Promise<void> {
    if (!this.accountManager.token || this.accountManager.account?.localOnly) {
      if (!silent) {
        this.setFriendsStatus("Do'stlar tizimi uchun server bilan aloqa kerak.", 'error');
      }
      this.updateFriendsBadges();
      this.renderFriendsUI();
      return;
    }
    try {
      this.friendsData = await this.accountManager.fetchFriends();
      if (this.activeDmFriend) {
        const refreshed = this.friendsData.friends.find((f) => f.id === this.activeDmFriend?.id);
        if (refreshed) {
          this.activeDmFriend = refreshed;
          this.updateActiveDmHeader();
        }
      }
      this.updateFriendsBadges();
      this.renderFriendsUI();
    } catch (err) {
      if (!silent) {
        this.setFriendsStatus(
          err instanceof Error ? err.message : "Do'stlarni yuklab bo'lmadi",
          'error'
        );
      }
    }
  }

  private updateFriendsBadges(): void {
    let unreadDmTotal = 0;
    for (const c of this.dmUnreadByFriend.values()) unreadDmTotal += c;
    const reqTotal = this.friendsData.incoming.length + this.pendingInvites.length;
    const navBadgeTotal = reqTotal + unreadDmTotal;
    this.refs.ftabFriendsCount.textContent = String(this.friendsData.friends.length);
    this.refs.ftabRequestsCount.textContent = String(reqTotal);
    this.refs.ftabRequestsCount.classList.toggle('hot', reqTotal > 0);
    this.refs.friendsBadge.textContent = navBadgeTotal > 9 ? '9+' : String(navBadgeTotal);
    this.refs.friendsBadge.classList.toggle('hidden', navBadgeTotal === 0);
  }

  private createFriendAvatarEl(
    name: string,
    online: boolean,
    busy: boolean
  ): HTMLElement {
    const av = document.createElement('div');
    av.className = 'f-avatar';
    av.textContent = (name.trim()[0] || '?').toUpperCase();
    const dot = document.createElement('span');
    dot.className = `f-presence-dot${busy ? ' in-room' : online ? ' online' : ''}`;
    av.appendChild(dot);
    return av;
  }

  private formatPresenceText(entry: {
    level: number;
    online: boolean;
    inRoom: boolean;
    roomCode: string | null;
    roomPhase: string | null;
    activity?: PlayerActivity;
    inGame?: boolean;
  }): { text: string; cls: string; busy: boolean } {
    if (entry.inRoom) {
      const state = entry.roomPhase === 'waiting' ? 'Xonada kutmoqda' : "O'yinda";
      return {
        text: `LVL ${entry.level} • ${state}${entry.roomCode ? ` (${entry.roomCode})` : ''}`,
        cls: 'in-room',
        busy: true,
      };
    }
    if (entry.inGame || entry.activity === 'bot' || entry.activity === 'training') {
      const modeLbl = entry.activity === 'training' ? 'TRAINING' : 'VS BOT';
      return {
        text: `LVL ${entry.level} • O'yinda (${modeLbl})`,
        cls: 'in-room',
        busy: true,
      };
    }
    if (entry.online) {
      return { text: `LVL ${entry.level} • Onlayn`, cls: 'online', busy: false };
    }
    return { text: `LVL ${entry.level} • Oflayn`, cls: '', busy: false };
  }

  private appendNameWithId(container: HTMLElement, name: string, playerCode?: string): void {
    container.textContent = name;
    if (playerCode) {
      const tag = document.createElement('span');
      tag.className = 'f-id-tag';
      tag.textContent = `#${playerCode}`;
      container.appendChild(tag);
    }
  }

  private getInviteCooldownRemaining(friendId: string): number {
    const until = this.inviteCooldownUntil.get(friendId) ?? 0;
    const rem = Math.ceil((until - Date.now()) / 1000);
    if (rem <= 0) {
      this.inviteCooldownUntil.delete(friendId);
      return 0;
    }
    return rem;
  }

  private renderFriendsUI(): void {
    if (this.accountManager.account) {
      this.refs.friendsMyId.textContent = this.accountManager.account.playerCode || '--------';
      this.refs.friendsMyName.textContent = this.accountManager.account.name;
    }

    // 1. Friends list (sorted: online first, then by name).
    // Preserve existing DOM nodes when friend state is unchanged so :hover / pointer clicks never flicker!
    const listEl = this.refs.friendsList;
    const sortedFriends = [...this.friendsData.friends].sort((a, b) => {
      const aRank = a.online ? (a.inRoom || a.inGame ? 1 : 2) : 0;
      const bRank = b.online ? (b.inRoom || b.inGame ? 1 : 2) : 0;
      if (aRank !== bRank) return bRank - aRank;
      return a.name.localeCompare(b.name);
    });
    const listSig = JSON.stringify({
      rc: this.net.roomCode || '',
      rows: sortedFriends.map((f) => [
        f.id,
        f.name,
        f.playerCode || '',
        f.level,
        f.online ? 1 : 0,
        f.inRoom ? 1 : 0,
        f.inGame ? 1 : 0,
        f.roomCode || '',
        f.roomPhase || '',
        f.activity || '',
        this.dmUnreadByFriend.get(f.id) ?? 0,
      ]),
    });

    if (listSig !== this.lastFriendsListSig || listEl.children.length === 0) {
      this.lastFriendsListSig = listSig;
      listEl.innerHTML = '';
      if (sortedFriends.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'mp-empty';
        empty.textContent = 'Hali do\'stlaringiz yo\'q. "QIDIRISH" orqali do\'st toping!';
        listEl.appendChild(empty);
      } else {
        for (const f of sortedFriends) {
          listEl.appendChild(this.buildFriendRow(f));
        }
      }
    } else {
      this.updateFriendInviteCooldownButtons();
    }

    // 2. Pending play requests / lobby invites
    const invLbl = this.refs.friendsInvitesLbl;
    const invList = this.refs.friendsInvitesList;
    invList.innerHTML = '';
    invLbl.classList.toggle('hidden', this.pendingInvites.length === 0);
    for (const inv of this.pendingInvites) {
      const row = document.createElement('div');
      row.className = 'f-row';

      const left = document.createElement('div');
      left.className = 'f-row-left';
      left.appendChild(this.createFriendAvatarEl(inv.hostName, true, true));
      const meta = document.createElement('div');
      meta.className = 'f-meta';
      const nm = document.createElement('div');
      nm.className = 'f-name';
      nm.textContent = `${inv.hostName}: "${inv.promptText || "Men bilan o'ynaysizmi?"}"`;
      const sub = document.createElement('div');
      sub.className = 'f-sub in-room';
      sub.textContent = `${MAP_NAMES[inv.mapId] ?? inv.mapId} • KOD: ${inv.roomCode} (${inv.playerCount}/${inv.maxPlayers})`;
      meta.append(nm, sub);
      left.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'f-actions';
      const accBtn = document.createElement('button');
      accBtn.type = 'button';
      accBtn.className = 'acc-btn primary compact';
      accBtn.textContent = 'KIRISH';
      accBtn.addEventListener('click', () => void this.acceptLobbyInvite(inv));

      const decBtn = document.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'acc-btn secondary compact';
      decBtn.textContent = 'RAD';
      decBtn.addEventListener('click', () => this.declineLobbyInvite(inv));

      actions.append(accBtn, decBtn);
      row.append(left, actions);
      invList.appendChild(row);
    }

    // 3. Incoming friend requests
    const inEl = this.refs.friendsIncomingList;
    inEl.innerHTML = '';
    if (this.friendsData.incoming.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty';
      empty.textContent = "Yangi so'rov yo'q";
      inEl.appendChild(empty);
    } else {
      for (const req of this.friendsData.incoming) {
        const row = document.createElement('div');
        row.className = 'f-row';

        const pres = this.formatPresenceText(req);
        const left = document.createElement('div');
        left.className = 'f-row-left';
        left.appendChild(this.createFriendAvatarEl(req.name, req.online, pres.busy));
        const meta = document.createElement('div');
        meta.className = 'f-meta';
        const nm = document.createElement('div');
        nm.className = 'f-name';
        this.appendNameWithId(nm, req.name, req.playerCode);
        const sub = document.createElement('div');
        sub.className = `f-sub ${pres.cls}`;
        sub.textContent = pres.text;
        meta.append(nm, sub);
        left.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'f-actions';
        const accBtn = document.createElement('button');
        accBtn.type = 'button';
        accBtn.className = 'acc-btn primary compact';
        accBtn.textContent = 'QABUL';
        accBtn.addEventListener('click', () => void this.handleFriendRespond(req.id, req.name, true));

        const decBtn = document.createElement('button');
        decBtn.type = 'button';
        decBtn.className = 'acc-btn secondary compact';
        decBtn.textContent = 'RAD';
        decBtn.addEventListener('click', () => void this.handleFriendRespond(req.id, req.name, false));

        actions.append(accBtn, decBtn);
        row.append(left, actions);
        inEl.appendChild(row);
      }
    }

    // 4. Outgoing friend requests
    const outEl = this.refs.friendsOutgoingList;
    outEl.innerHTML = '';
    if (this.friendsData.outgoing.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty';
      empty.textContent = "Yuborilgan so'rov yo'q";
      outEl.appendChild(empty);
    } else {
      for (const req of this.friendsData.outgoing) {
        const row = document.createElement('div');
        row.className = 'f-row';

        const pres = this.formatPresenceText(req);
        const left = document.createElement('div');
        left.className = 'f-row-left';
        left.appendChild(this.createFriendAvatarEl(req.name, req.online, pres.busy));
        const meta = document.createElement('div');
        meta.className = 'f-meta';
        const nm = document.createElement('div');
        nm.className = 'f-name';
        this.appendNameWithId(nm, req.name, req.playerCode);
        const sub = document.createElement('div');
        sub.className = 'f-sub';
        sub.textContent = `LVL ${req.level} • Kutilmoqda...`;
        meta.append(nm, sub);
        left.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'f-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'acc-btn secondary compact';
        cancelBtn.textContent = 'BEKOR';
        cancelBtn.addEventListener('click', () => void this.handleFriendRemove(req.id, req.name, true));

        actions.appendChild(cancelBtn);
        row.append(left, actions);
        outEl.appendChild(row);
      }
    }
  }

  private buildFriendRow(f: FriendEntry): HTMLElement {
    const row = document.createElement('div');
    row.className = 'f-row';

    const pres = this.formatPresenceText(f);
    const left = document.createElement('div');
    left.className = 'f-row-left';
    left.appendChild(this.createFriendAvatarEl(f.name, f.online, pres.busy));

    const meta = document.createElement('div');
    meta.className = 'f-meta';
    const nm = document.createElement('div');
    nm.className = 'f-name';
    this.appendNameWithId(nm, f.name, f.playerCode);
    const sub = document.createElement('div');
    sub.className = `f-sub ${pres.cls}`;
    sub.textContent = pres.text;
    meta.append(nm, sub);
    left.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'f-actions';

    // 1-on-1 Friend Chat button with unread badge
    const unread = this.dmUnreadByFriend.get(f.id) ?? 0;
    const chatBtn = document.createElement('button');
    chatBtn.type = 'button';
    chatBtn.className = 'acc-btn secondary compact f-chat-btn';
    chatBtn.textContent = 'CHAT';
    if (unread > 0) {
      const dot = document.createElement('span');
      dot.className = 'f-unread-dot';
      dot.textContent = unread > 9 ? '9+' : String(unread);
      chatBtn.appendChild(dot);
    }
    chatBtn.addEventListener('click', () => void this.openFriendDm(f));

    // Play Request ("Men bilan o'ynaysizmi?") / Lobby Invite button with anti-spam cooldown!
    const sameRoom = Boolean(this.net.roomCode && f.roomCode === this.net.roomCode);
    const cooldownLeft = this.getInviteCooldownRemaining(f.id);
    const inviteBtn = document.createElement('button');
    inviteBtn.type = 'button';
    inviteBtn.className = 'acc-btn primary compact f-invite-btn';
    inviteBtn.dataset.inviteFriendId = f.id;
    inviteBtn.dataset.inviteOnline = f.online ? '1' : '0';
    inviteBtn.dataset.inviteIngame = f.inGame ? '1' : '0';
    inviteBtn.dataset.inviteSameroom = sameRoom ? '1' : '0';
    if (sameRoom) {
      inviteBtn.textContent = 'XONADA';
      inviteBtn.disabled = true;
    } else if (cooldownLeft > 0) {
      inviteBtn.textContent = `${cooldownLeft}s`;
      inviteBtn.disabled = true;
    } else {
      inviteBtn.textContent = f.inGame ? "SO'RASH" : 'CHAQIRISH';
      inviteBtn.title = `"Men bilan o'ynaysizmi?" so'rovini yuborish`;
      inviteBtn.disabled = !f.online;
    }
    inviteBtn.addEventListener('click', () => void this.inviteFriendToLobby(f));

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'acc-btn secondary compact f-remove-btn';
    removeBtn.textContent = '✕';
    removeBtn.title = "Do'stlardan o'chirish";
    removeBtn.addEventListener('click', () => void this.handleFriendRemove(f.id, f.name, false));

    actions.append(chatBtn, inviteBtn, removeBtn);
    row.append(left, actions);
    return row;
  }

  private updateFriendInviteCooldownButtons(): void {
    const btns = this.refs.friendsList.querySelectorAll<HTMLButtonElement>('button[data-invite-friend-id]');
    btns.forEach((btn) => {
      const friendId = btn.dataset.inviteFriendId || '';
      const sameRoom = btn.dataset.inviteSameroom === '1';
      const online = btn.dataset.inviteOnline === '1';
      const inGame = btn.dataset.inviteIngame === '1';
      if (sameRoom) {
        btn.textContent = 'XONADA';
        btn.disabled = true;
        return;
      }
      const cd = this.getInviteCooldownRemaining(friendId);
      if (cd > 0) {
        btn.textContent = `${cd}s`;
        btn.disabled = true;
      } else {
        btn.textContent = inGame ? "SO'RASH" : 'CHAQIRISH';
        btn.disabled = !online;
      }
    });
  }

  private updateActiveDmHeader(): void {
    const f = this.activeDmFriend;
    if (!f) return;
    const pres = this.formatPresenceText(f);
    this.refs.friendsDmName.textContent = f.name;
    this.refs.friendsDmSub.textContent = `${f.playerCode ? `#${f.playerCode} • ` : ''}${pres.text}`;
    const sameRoom = Boolean(this.net.roomCode && f.roomCode === this.net.roomCode);
    const cd = this.getInviteCooldownRemaining(f.id);
    this.refs.friendsDmInvite.disabled = !f.online || sameRoom || cd > 0;
    this.refs.friendsDmInvite.textContent = sameRoom
      ? 'XONADA'
      : cd > 0
        ? `${cd}s`
        : f.inGame
          ? "SO'RASH"
          : 'CHAQIRISH';
  }

  private async openFriendDm(friend: FriendEntry): Promise<void> {
    this.activeDmFriend = friend;
    this.dmUnreadByFriend.delete(friend.id);
    this.updateFriendsBadges();
    this.setFriendsStatus('');

    this.refs.friendsTabs.classList.add('hidden');
    this.refs.friendsDialog.querySelectorAll<HTMLElement>('.f-pane').forEach((p) => {
      p.classList.remove('active');
    });
    this.refs.friendsDmPanel.classList.remove('hidden');
    this.updateActiveDmHeader();
    this.refs.friendsDmMessages.innerHTML = '<div class="mp-empty">Yuklanmoqda...</div>';
    this.refs.friendsDmInput.focus();

    try {
      const history = await this.accountManager.fetchDirectMessages(friend.id);
      this.dmHistory.set(friend.id, history);
    } catch (err) {
      this.setFriendsStatus(err instanceof Error ? err.message : "Chatni yuklab bo'lmadi", 'error');
    }
    if (this.activeDmFriend?.id === friend.id) {
      this.renderActiveDmMessages();
    }
  }

  private closeFriendDm(restoreTab: boolean): void {
    this.activeDmFriend = null;
    this.refs.friendsDmPanel.classList.add('hidden');
    this.refs.friendsTabs.classList.remove('hidden');
    if (restoreTab) {
      this.refs.friendsDialog.querySelectorAll<HTMLElement>('.f-pane').forEach((pane) => {
        pane.classList.toggle('active', pane.dataset.fpane === this.activeFriendsTab);
      });
      this.renderFriendsUI();
    }
  }

  private renderActiveDmMessages(): void {
    const f = this.activeDmFriend;
    if (!f) return;
    const list = this.dmHistory.get(f.id) ?? [];
    const box = this.refs.friendsDmMessages;
    box.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty';
      empty.textContent = `${f.name} bilan suhbatni boshlang!`;
      box.appendChild(empty);
      return;
    }
    const myId = this.accountManager.account?.id;
    for (const m of list) {
      const item = document.createElement('div');
      item.className = `f-dm-msg${m.senderId === myId ? ' mine' : ''}`;
      const body = document.createElement('div');
      body.className = 'f-dm-msg-body';
      body.textContent = m.body;
      const time = document.createElement('div');
      time.className = 'f-dm-msg-time';
      try {
        const dt = new Date(m.createdAt);
        time.textContent = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      } catch {
        time.textContent = '';
      }
      item.append(body, time);
      box.appendChild(item);
    }
    box.scrollTop = box.scrollHeight;
  }

  private sendActiveDm(): void {
    const f = this.activeDmFriend;
    if (!f || !this.accountManager.token) return;
    const text = this.refs.friendsDmInput.value.trim();
    if (!text) return;
    this.refs.friendsDmInput.value = '';
    this.ensurePresenceConnected();
    this.net.send({
      type: 'dm_chat',
      targetAccountId: f.id,
      body: text,
      token: this.accountManager.token,
    });
  }

  private sendRoomChatFromInput(input: HTMLInputElement): void {
    const text = input.value.trim();
    if (!text || !this.net.roomCode) return;
    input.value = '';
    this.net.send({ type: 'room_chat', body: text });
  }

  private renderRoomChatList(): void {
    const listEl = this.refs.mpRoomChatList;
    listEl.innerHTML = '';
    if (this.roomChatHistory.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-chat-empty';
      empty.textContent = "Xonadagi o'yinchilar bilan suhbatlashing...";
      listEl.appendChild(empty);
      return;
    }
    for (const m of this.roomChatHistory) {
      const line = document.createElement('div');
      line.className = 'mp-chat-line';
      const author = document.createElement('span');
      author.className = `chat-author ${m.team === 0 ? 'blue' : 'red'}`;
      author.textContent = `${m.senderName}:`;
      const text = document.createTextNode(m.body);
      line.append(author, text);
      listEl.appendChild(line);
    }
    listEl.scrollTop = listEl.scrollHeight;
  }

  private pushHudChatMessage(m: RoomChatMsg): void {
    const item = document.createElement('div');
    const isEnemy = m.team !== this.myTeam;
    item.className = `hud-chat-item${isEnemy ? ' enemy' : ''}`;
    const strong = document.createElement('strong');
    strong.textContent = `${m.senderName}:`;
    item.append(strong, document.createTextNode(m.body));
    this.refs.hudChatFeed.appendChild(item);
    while (this.refs.hudChatFeed.children.length > 5) {
      this.refs.hudChatFeed.firstChild?.remove();
    }
    setTimeout(() => {
      if (!this.hudChatOpen) item.remove();
    }, 10500);
  }

  private syncHudChatVisibility(): void {
    const show = this.gameMode === 'online' && this.onlineMatchActive && this.phase !== 'menu';
    this.refs.hudChatBox.classList.toggle('hidden', !show);
    this.refs.hudChatBtn.classList.toggle('hidden', !show);
    if (!show) this.closeHudChat();
  }

  private openHudChat(): void {
    if (this.gameMode !== 'online' || !this.onlineMatchActive || this.phase === 'menu') return;
    this.hudChatOpen = true;
    this.player.clearInputs();
    this.weapons.clearInput();
    this.refs.hudChatBox.classList.add('open');
    this.refs.hudChatForm.classList.remove('hidden');
    this.refs.hudChatInput.value = '';
    this.refs.hudChatInput.focus();
  }

  private closeHudChat(): void {
    if (!this.hudChatOpen && this.refs.hudChatForm.classList.contains('hidden')) return;
    this.hudChatOpen = false;
    this.refs.hudChatBox.classList.remove('open');
    this.refs.hudChatForm.classList.add('hidden');
    this.refs.hudChatInput.blur();
  }

  private async runPlayerSearch(): Promise<void> {
    if (!this.accountManager.token || this.accountManager.account?.localOnly) {
      this.refs.friendsSearchList.innerHTML =
        '<div class="mp-empty">Qidirish uchun serverga ulangan akkaunt kerak.</div>';
      return;
    }
    const q = this.refs.friendsSearchInput.value.trim();
    try {
      const results = await this.accountManager.searchPlayers(q);
      this.renderSearchResults(results, q);
    } catch (err) {
      this.setFriendsStatus(err instanceof Error ? err.message : 'Qidirishda xatolik', 'error');
    }
  }

  private renderSearchResults(results: PlayerSearchResult[], query: string): void {
    const listEl = this.refs.friendsSearchList;
    listEl.innerHTML = '';
    if (results.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty';
      empty.textContent = query
        ? `"${query}" bo'yicha o'yinchi topilmadi`
        : "Hozircha boshqa o'yinchilar topilmadi";
      listEl.appendChild(empty);
      return;
    }

    for (const p of results) {
      const row = document.createElement('div');
      row.className = 'f-row';

      const pres = this.formatPresenceText(p);
      const left = document.createElement('div');
      left.className = 'f-row-left';
      left.appendChild(this.createFriendAvatarEl(p.name, p.online, pres.busy));

      const meta = document.createElement('div');
      meta.className = 'f-meta';
      const nm = document.createElement('div');
      nm.className = 'f-name';
      this.appendNameWithId(nm, p.name, p.playerCode);
      const sub = document.createElement('div');
      sub.className = `f-sub ${pres.cls}`;
      sub.textContent = pres.text;
      meta.append(nm, sub);
      left.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'f-actions';

      const btn = document.createElement('button');
      btn.type = 'button';
      if (p.relation === 'friends') {
        btn.className = 'acc-btn secondary compact';
        btn.textContent = "DO'STINGIZ";
        btn.disabled = true;
      } else if (p.relation === 'outgoing') {
        btn.className = 'acc-btn secondary compact';
        btn.textContent = 'YUBORILGAN';
        btn.disabled = true;
      } else if (p.relation === 'incoming') {
        btn.className = 'acc-btn primary compact';
        btn.textContent = 'QABUL';
        btn.addEventListener('click', () => void this.handleFriendRespond(p.id, p.name, true));
      } else {
        btn.className = 'acc-btn primary compact';
        btn.textContent = "+ DO'ST";
        btn.addEventListener('click', () => void this.handleFriendSendRequest(p.id, p.name));
      }

      actions.appendChild(btn);
      row.append(left, actions);
      listEl.appendChild(row);
    }
  }

  private async handleFriendSendRequest(targetId: string, name: string): Promise<void> {
    try {
      const res = await this.accountManager.sendFriendRequest(targetId);
      this.setFriendsStatus(
        res.autoAccepted
          ? `${name} bilan do'st bo'ldingiz!`
          : `${name} ga do'stlik so'rovi yuborildi.`,
        'success'
      );
      await this.refreshFriends(true);
      if (this.activeFriendsTab === 'search') {
        await this.runPlayerSearch();
      }
    } catch (err) {
      this.setFriendsStatus(err instanceof Error ? err.message : "So'rov yuborib bo'lmadi", 'error');
    }
  }

  private async handleFriendRespond(requesterId: string, name: string, accept: boolean): Promise<void> {
    try {
      await this.accountManager.respondFriendRequest(requesterId, accept);
      this.setFriendsStatus(
        accept ? `${name} do'stlaringizga qo'shildi!` : `${name} so'rovi rad etildi.`,
        accept ? 'success' : ''
      );
      await this.refreshFriends(true);
      if (this.activeFriendsTab === 'search') {
        await this.runPlayerSearch();
      }
    } catch (err) {
      this.setFriendsStatus(err instanceof Error ? err.message : 'Xatolik yuz berdi', 'error');
    }
  }

  private async handleFriendRemove(targetId: string, name: string, isCancel: boolean): Promise<void> {
    try {
      await this.accountManager.removeFriend(targetId);
      this.setFriendsStatus(
        isCancel ? `${name} ga yuborilgan so'rov bekor qilindi.` : `${name} do'stlardan o'chirildi.`
      );
      await this.refreshFriends(true);
      if (this.activeFriendsTab === 'search') {
        await this.runPlayerSearch();
      }
    } catch (err) {
      this.setFriendsStatus(err instanceof Error ? err.message : 'Xatolik yuz berdi', 'error');
    }
  }

  private async inviteFriendToLobby(friend: FriendEntry): Promise<void> {
    if (!this.accountManager.account || !this.accountManager.token) {
      this.setFriendsStatus('Avval akkauntga kiring!', 'error');
      return;
    }
    const cd = this.getInviteCooldownRemaining(friend.id);
    if (cd > 0) {
      this.setFriendsStatus(
        `So'rovni juda tez yuboryapsiz! ${cd} soniyadan keyin qayta urinib ko'ring.`,
        'error'
      );
      return;
    }
    this.setFriendsStatus(`${friend.name} ga "Men bilan o'ynaysizmi?" yuborilmoqda...`);
    try {
      await this.net.connect();
    } catch {
      this.setFriendsStatus('Serverga ulanib bo‘lmadi.', 'error');
      return;
    }
    const rawName = sanitizeNicknameInput(this.refs.playerNameInput.value);
    this.localName = rawName.length >= 2 ? rawName : this.accountManager.account.name || 'SIZ';
    this.net.send({
      type: 'invite_friend',
      targetAccountId: friend.id,
      mapId: this.currentMapId,
      name: this.localName,
      token: this.accountManager.token,
    });
  }

  private showInviteToast(invite: LobbyInviteMsg): void {
    this.activeToastInvite = invite;
    this.inviteToastTimer = 20;
    const recipientInGame = this.phase !== 'menu';
    const showHotkeys = recipientInGame && !this.useTouch();
    this.refs.inviteToast.classList.toggle('in-game-compact', recipientInGame);
    this.refs.inviteToastKicker.textContent = recipientInGame ? "O'YIN SO'ROVI" : 'XONAGA CHAQIRUV';
    this.refs.inviteToastTitle.textContent = `${invite.hostName}: "${invite.promptText || "Men bilan o'ynaysizmi?"}"`;
    this.refs.inviteToastSub.textContent = `${MAP_NAMES[invite.mapId] ?? invite.mapId} • Xona: ${invite.roomCode}${showHotkeys ? " • [Y] Kutib turing  [N] Yo'q" : ''}`;
    this.refs.inviteAcceptBtn.classList.toggle('hidden', recipientInGame);
    this.refs.inviteWaitBtn.textContent = showHotkeys ? 'Ha, kutib turing [Y]' : 'Ha, kutib turing';
    this.refs.inviteDeclineBtn.textContent = showHotkeys ? "Yo'q, hozir emas [N]" : "Yo'q, hozir emas";
    this.refs.inviteToast.classList.remove('hidden');
  }

  private hideInviteToast(): void {
    this.activeToastInvite = null;
    this.inviteToastTimer = 0;
    this.refs.inviteToast.classList.add('hidden');
  }

  private showReplyToast(kicker: string, text: string, tone: 'ok' | 'muted' = 'ok', durationSec = 8): void {
    this.replyToastTimer = durationSec;
    this.refs.replyToastKicker.textContent = kicker;
    this.refs.replyToastText.textContent = text;
    this.refs.replyToast.classList.toggle('declined', tone === 'muted');
    this.refs.replyToast.classList.remove('hidden');
  }

  private hideReplyToast(): void {
    this.replyToastTimer = 0;
    this.refs.replyToast.classList.add('hidden');
  }

  private replyWaitToInvite(invite: LobbyInviteMsg): void {
    if (this.activeToastInvite?.roomCode === invite.roomCode) {
      this.hideInviteToast();
    }
    this.net.send({
      type: 'play_request_reply',
      hostAccountId: invite.hostAccountId,
      roomCode: invite.roomCode,
      reply: 'wait',
    });
    this.showReplyToast(
      'JAVOB YUBORILDI',
      `${invite.hostName} ga "Ha, kutib turing" yuborildi (Xona So'rovlarda saqlandi)`,
      'ok',
      6
    );
  }

  private async acceptLobbyInvite(invite: LobbyInviteMsg): Promise<void> {
    this.audio.unlock();
    if (!this.accountManager.account) {
      this.openAuthDialog(false);
      return;
    }
    this.pendingInvites = this.pendingInvites.filter((i) => i.roomCode !== invite.roomCode);
    if (this.activeToastInvite?.roomCode === invite.roomCode) {
      this.hideInviteToast();
    }
    this.updateFriendsBadges();
    if (this.refs.friendsDialog.open) {
      this.refs.friendsDialog.close('invite_accepted');
    }

    // Exit any active VS Bot / Training play session cleanly before entering friend's online room
    if (this.isLocked || this.phase !== 'menu') {
      this.returnToLobby();
    }
    this.enterOnlineModeForRoom();
    this.switchMenuTab('play');
    this.refs.mpStatus.textContent = `${invite.hostName} xonasiga (${invite.roomCode}) kirilmoqda...`;

    try {
      await this.net.connect();
    } catch {
      this.refs.mpStatus.textContent = 'Serverga ulanib bo‘lmadi!';
      return;
    }

    const rawName = this.refs.playerNameInput.value.trim();
    this.localName = rawName || this.accountManager.account.name || 'SIZ';
    this.net.send({
      type: 'join_room',
      code: invite.roomCode,
      name: this.localName,
      password: '',
      token: this.accountManager.token ?? '',
    });
  }

  private declineLobbyInvite(invite: LobbyInviteMsg): void {
    this.pendingInvites = this.pendingInvites.filter((i) => i.roomCode !== invite.roomCode);
    if (this.activeToastInvite?.roomCode === invite.roomCode) {
      this.hideInviteToast();
    }
    this.net.send({
      type: 'play_request_reply',
      hostAccountId: invite.hostAccountId,
      roomCode: invite.roomCode,
      reply: 'decline',
    });
    this.updateFriendsBadges();
    this.renderFriendsUI();
  }

  private enterOnlineModeForRoom(): void {
    if (this.gameMode === 'online') return;
    this.gameMode = 'online';
    this.refs.gameModeTabs.querySelectorAll<HTMLButtonElement>('.gmt-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.gm === 'online');
    });
    const panelEl = this.refs.overlay.querySelector('.panel');
    panelEl?.classList.add('lobby-mode');
    this.refs.onlineBox.classList.remove('hidden');
    this.refs.diffGroup.classList.add('hidden');
    this.refs.trainingCard.classList.add('hidden');
    this.refs.diffLabel.textContent = 'ONLINE';
    this.refs.overlayTag.textContent = 'ONLINE 3V3 • 10 GACHA';
    this.bot.alive = false;
    this.bot.group.visible = false;
    this.trainingRange.setVisible(false);
    this.weapons.infiniteAmmo = false;
    this.refs.botLabel.classList.add('hidden');
    this.weapons.setTargets(Array.from(this.remotePlayers.values()).filter((r) => !r.isTeammate));
    if (!this.onlineMatchActive) {
      this.refs.playBtn.classList.add('hidden');
      this.refs.restartBtn.classList.add('hidden');
      this.refs.lobbyBtn.classList.add('hidden');
    }
    this.updateMapSelectorVisibility();
    this.updateScoreboard();
    this.syncLobbyVisualMode();
  }

  private setAvatarContent(el: HTMLElement, acc: PlayerAccount | null): void {
    el.innerHTML = '';
    if (acc?.avatarUrl) {
      const img = document.createElement('img');
      img.src = acc.avatarUrl;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => {
        el.textContent = (acc.name.trim()[0] || 'P').toUpperCase();
      };
      el.appendChild(img);
      return;
    }
    if (acc?.provider === 'ghost') {
      el.innerHTML =
        '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="currentColor" aria-hidden="true"><path d="M12 2C7.58 2 4 5.58 4 10v9.5c0 .7.8 1.1 1.35.67l2.15-1.67 2.25 1.75c.44.34 1.06.34 1.5 0L12 19.67l.75.58c.44.34 1.06.34 1.5 0l2.25-1.75 2.15 1.67c.55.43 1.35.03 1.35-.67V10c0-4.42-3.58-8-8-8zm-2.5 9.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>';
      return;
    }
    el.textContent = ((acc?.name || 'R').trim()[0] || 'R').toUpperCase();
  }

  private renderAccountUI(acc: PlayerAccount | null): void {
    this.setAvatarContent(this.refs.accBarAvatar, acc);
    if (!acc) {
      this.refs.accBarName.textContent = 'KIRISH';
      this.refs.accBarBadge.textContent = 'AKKAUNT';
      this.refs.accBarBadge.className = 'acc-bar-badge ghost';
      this.refs.accBarLevel.textContent = 'LVL 1';
      this.refs.accBarXpFill.style.width = '0%';
      this.refs.accBarCoins.textContent = '0';
      return;
    }

    const isGoogle = acc.provider === 'google';
    this.refs.accBarName.textContent = acc.name;
    this.refs.accBarBadge.textContent = isGoogle ? 'GOOGLE' : 'GHOST';
    this.refs.accBarBadge.className = `acc-bar-badge ${isGoogle ? 'google' : 'ghost'}`;
    this.refs.accBarLevel.textContent = `LVL ${acc.level}`;
    this.refs.accBarXpFill.style.width = `${acc.progressPct}%`;
    this.refs.accBarCoins.textContent = acc.coins.toLocaleString('en-US');

    // Sync default multiplayer callsign with account name
    this.localName = acc.name;
    if (document.activeElement !== this.refs.playerNameInput) {
      this.refs.playerNameInput.value = acc.name;
      this.refs.mpLocalAvatar.textContent = (acc.name.trim()[0] || 'S').toUpperCase();
    }

    // Keep Profile modal synchronized if open
    if (this.refs.profileDialog.open) {
      this.populateProfileFields(acc);
    }
  }

  private populateProfileFields(acc: PlayerAccount): void {
    const isGoogle = acc.provider === 'google';
    this.setAvatarContent(this.refs.profAvatar, acc);
    this.refs.profName.textContent = acc.name;
    this.refs.profPlayerCode.textContent = acc.playerCode || '--------';
    this.refs.profProviderBadge.textContent = isGoogle ? 'GOOGLE' : 'GHOST';
    this.refs.profProviderBadge.className = `acc-bar-badge ${isGoogle ? 'google' : 'ghost'}`;
    this.refs.profEmail.textContent = isGoogle
      ? acc.email || 'Google akkaunt ulangan'
      : acc.localOnly
        ? 'Ghost akkaunt (oflayn saqlanmoqda)'
        : 'Ghost akkaunt • Google’ga ulash mumkin';
    this.refs.profLevel.textContent = `LVL ${acc.level}`;
    this.refs.profXpProgress.max = Math.max(1, acc.xpForNextLevel);
    this.refs.profXpProgress.value = acc.xpInLevel;
    this.refs.profXpText.textContent = `${acc.xpInLevel} / ${acc.xpForNextLevel} XP (Jami: ${acc.totalXp})`;
    this.refs.profCoins.textContent = acc.coins.toLocaleString('en-US');
    this.refs.profStatMatches.textContent = String(acc.stats.matchesPlayed);
    this.refs.profStatWins.textContent = String(acc.stats.wins);
    this.refs.profStatKills.textContent = String(acc.stats.kills);
    this.refs.profStatHeadshots.textContent = String(acc.stats.headshots);
    if (document.activeElement !== this.refs.profileNameInput) {
      this.refs.profileNameInput.value = acc.name;
    }
    this.refs.profLinkGoogleBox.classList.toggle('hidden', isGoogle);
  }

  private setAuthStatus(text: string, tone: '' | 'error' | 'success' = ''): void {
    this.refs.authStatus.textContent = text;
    this.refs.authStatus.className = `acc-status${tone ? ` ${tone}` : ''}`;
  }

  private setProfileStatus(text: string, tone: '' | 'error' | 'success' = ''): void {
    this.refs.profileStatus.textContent = text;
    this.refs.profileStatus.className = `acc-status${tone ? ` ${tone}` : ''}`;
  }

  private openAuthDialog(allowClose: boolean): void {
    if (this.refs.profileDialog.open) {
      this.refs.profileDialog.close();
    }
    this.setAuthStatus('');
    this.refs.ghostNameInput.setCustomValidity('');
    this.refs.ghostNameInput.removeAttribute('aria-invalid');
    this.refs.ghostNameInput.value = '';
    this.refs.authDialogClose.classList.toggle('hidden', !allowClose);
    this.refs.authDialog.setAttribute('closedby', allowClose ? 'any' : 'none');

    if (!this.refs.authDialog.open) {
      this.refs.authDialog.showModal();
    }
    void this.setupGoogleButtonInAuthDialog();
  }

  private openProfileDialog(): void {
    const acc = this.accountManager.account;
    if (!acc) {
      this.openAuthDialog(false);
      return;
    }
    this.setProfileStatus('');
    this.refs.profSignoutConfirm.classList.add('hidden');
    this.refs.profileNameInput.setCustomValidity('');
    this.refs.profileNameInput.removeAttribute('aria-invalid');
    this.populateProfileFields(acc);

    if (!this.refs.profileDialog.open) {
      this.refs.profileDialog.showModal();
    }

    if (acc.provider === 'ghost') {
      void this.setupGoogleButtonInProfileDialog();
    }
  }

  private async setupGoogleButtonInAuthDialog(): Promise<void> {
    await this.accountManager.fetchConfig();
    if (!this.refs.authDialog.open) return;

    if (!this.accountManager.config.googleEnabled) {
      this.refs.authGoogleSlot.innerHTML = '';
      this.refs.authGoogleFallbackBtn.classList.remove('hidden');
      this.refs.authGoogleHint.classList.remove('hidden');
      this.refs.authGoogleHint.textContent =
        "Google Sign-In faollashishi uchun .env yoki Render sozlamasiga GOOGLE_CLIENT_ID qo'shing.";
      return;
    }

    this.refs.authGoogleFallbackBtn.classList.add('hidden');
    this.refs.authGoogleHint.classList.add('hidden');
    const rendered = await this.accountManager.renderGoogleButton(this.refs.authGoogleSlot, {
      mode: 'login',
      onCredential: (credential) => {
        void this.handleGoogleCredential(credential, false);
      },
    });
    if (!rendered) {
      this.refs.authGoogleFallbackBtn.classList.remove('hidden');
      this.refs.authGoogleHint.classList.remove('hidden');
      this.refs.authGoogleHint.textContent =
        "Google SDK yuklanmadi (internet aloqasini tekshiring). Hozircha Ghost akkaunt bilan kiring.";
    }
  }

  private async setupGoogleButtonInProfileDialog(): Promise<void> {
    await this.accountManager.fetchConfig();
    if (!this.refs.profileDialog.open || this.accountManager.account?.provider === 'google') return;

    if (!this.accountManager.config.googleEnabled) {
      this.refs.profGoogleLinkSlot.innerHTML = '';
      this.refs.profGoogleLinkFallback.classList.remove('hidden');
      this.refs.profGoogleLinkHint.classList.remove('hidden');
      this.refs.profGoogleLinkHint.textContent =
        "Google'ga ulash uchun serverda GOOGLE_CLIENT_ID o'rnatilgan bo'lishi kerak.";
      return;
    }

    this.refs.profGoogleLinkFallback.classList.add('hidden');
    this.refs.profGoogleLinkHint.classList.add('hidden');
    const rendered = await this.accountManager.renderGoogleButton(this.refs.profGoogleLinkSlot, {
      mode: 'link',
      onCredential: (credential) => {
        void this.handleGoogleCredential(credential, true);
      },
    });
    if (!rendered) {
      this.refs.profGoogleLinkFallback.classList.remove('hidden');
      this.refs.profGoogleLinkHint.classList.remove('hidden');
      this.refs.profGoogleLinkHint.textContent = "Google SDK yuklanmadi. Internet aloqasini tekshiring.";
    }
  }

  private async handleGhostSubmit(): Promise<void> {
    this.refs.ghostSubmitBtn.disabled = true;
    this.setAuthStatus('Ghost akkaunt yaratilmoqda...');
    try {
      const acc = await this.accountManager.createGhostAccount(this.refs.ghostNameInput.value);
      this.setAuthStatus(`Xush kelibsiz, ${acc.name}!`, 'success');
      this.refs.authDialog.close('ghost');
    } catch (err) {
      this.setAuthStatus(err instanceof Error ? err.message : 'Xatolik yuz berdi', 'error');
    } finally {
      this.refs.ghostSubmitBtn.disabled = false;
    }
  }

  private async handleGoogleCredential(credential: string, linkCurrent: boolean): Promise<void> {
    if (linkCurrent) {
      this.setProfileStatus("Google akkauntga ulanmoqda...");
    } else {
      this.setAuthStatus("Google akkaunt tasdiqlanmoqda...");
    }

    try {
      const res = await this.accountManager.authenticateWithGoogle(credential, linkCurrent);
      if (linkCurrent) {
        this.populateProfileFields(res.account);
        this.setProfileStatus(
          res.upgraded
            ? "Google akkaunt ulandi! Barcha level va pullaringiz saqlandi."
            : "Google akkauntga muvaffaqiyatli kirdingiz!",
          'success'
        );
      } else {
        this.setAuthStatus(`Xush kelibsiz, ${res.account.name}!`, 'success');
        this.refs.authDialog.close('google');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google bilan kirishda xatolik';
      if (linkCurrent) this.setProfileStatus(msg, 'error');
      else this.setAuthStatus(msg, 'error');
    }
  }

  private async handleProfileRename(): Promise<void> {
    this.refs.profileNameSaveBtn.disabled = true;
    this.setProfileStatus('Saqlanmoqda...');
    try {
      const updated = await this.accountManager.updateDisplayName(this.refs.profileNameInput.value);
      this.populateProfileFields(updated);
      this.net.setAuthToken(this.accountManager.token);
      this.setProfileStatus('Ismingiz muvaffaqiyatli saqlandi!', 'success');
    } catch (err) {
      this.setProfileStatus(err instanceof Error ? err.message : 'Xatolik yuz berdi', 'error');
    } finally {
      this.refs.profileNameSaveBtn.disabled = false;
    }
  }

  private performSignOut(): void {
    this.refs.profSignoutConfirm.classList.add('hidden');
    if (this.presenceReconnectTimer) {
      window.clearTimeout(this.presenceReconnectTimer);
      this.presenceReconnectTimer = 0;
    }
    if (this.gameMode === 'online' && this.net.roomCode) {
      this.returnToLobby();
    }
    this.net.disconnect();
    this.accountManager.signOut();
    if (this.refs.profileDialog.open) {
      this.refs.profileDialog.close('signout');
    }
    if (this.refs.friendsDialog.open) {
      this.refs.friendsDialog.close('signout');
    }
    this.openAuthDialog(false);
  }

  private async awardBotRoundReward(
    playerWon: boolean,
    headshot: boolean,
    detail: string,
    scoreLine: string
  ): Promise<void> {
    if (!this.accountManager.account) return;
    const reward = await this.accountManager.recordBotRound({
      difficulty: this.bot.difficulty,
      won: playerWon,
      headshot,
    });
    if (!reward) return;
    this.lastMatchReward = reward;
    if (reward.leveledUp) {
      this.audio.playRoundEnd(true);
    }
    if (this.gameMode === 'bot' && this.phase === 'round_end') {
      const bonus = reward.leveledUp
        ? `LEVEL UP! LVL ${reward.newLevel} • +${reward.xpGained} XP • +${reward.coinsGained} 💰`
        : `+${reward.xpGained} XP • +${reward.coinsGained} 💰`;
      this.refs.bannerSub.textContent = `${detail} • ${scoreLine} • ${bonus}`;
    }
  }

  private renderMatchRewardCard(): void {
    const reward = this.lastMatchReward;
    const acc = this.accountManager.account;
    if (!reward || !acc) {
      this.refs.matchRewardCard.classList.add('hidden');
      return;
    }

    this.refs.matchRewardCard.classList.remove('hidden');
    this.refs.matchRewardCard.classList.toggle('leveled-up', reward.leveledUp);
    this.refs.rewardXpVal.textContent = `+${reward.xpGained} XP`;
    this.refs.rewardCoinsVal.textContent = `+${reward.coinsGained.toLocaleString('en-US')} 💰`;
    this.refs.rewardLevelText.textContent = `LVL ${acc.level} • ${acc.xpInLevel} / ${acc.xpForNextLevel} XP • Jami pul: ${acc.coins.toLocaleString('en-US')}`;
    this.refs.rewardXpFill.style.width = `${acc.progressPct}%`;
    if (reward.leveledUp) {
      this.refs.rewardLevelupBadge.textContent = `LEVEL UP! LVL ${reward.oldLevel} → LVL ${reward.newLevel}`;
      this.refs.rewardLevelupBadge.classList.remove('hidden');
    } else {
      this.refs.rewardLevelupBadge.classList.add('hidden');
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private openPasswordPrompt(code: string): void {
    this.pendingLockedRoomCode = code;
    this.refs.mpPassLabel.textContent = `${code} xonasi paroli (max 4):`;
    this.refs.mpJoinPass.value = '';
    this.refs.mpPassPrompt.classList.remove('hidden');
    this.refs.mpJoinPass.focus();
  }

  private async refreshRoomList(): Promise<void> {
    try {
      await this.net.connect();
      this.net.send({ type: 'list_rooms' });
    } catch {
      this.refs.mpStatus.textContent = 'Server topilmadi! Terminalda "pnpm.cmd run server" ni ishga tushiring.';
    }
  }

  private canManageCurrentRoom(): boolean {
    if (this.gameMode !== 'online' || !this.net.roomCode) return false;
    if (this.net.slot === this.net.hostSlot) return true;
    return this.net.managerSlots.includes(this.net.slot);
  }

  private canChangeMapNow(): boolean {
    if (this.gameMode !== 'online' || !this.net.roomCode) return true;
    return (
      this.canManageCurrentRoom() &&
      (this.onlineRoomPhase === 'waiting' || this.onlineRoomPhase === 'match_end')
    );
  }

  private updateMapSelectorVisibility(): void {
    const inOnlineRoom = this.gameMode === 'online' && Boolean(this.net.roomCode);
    if (!inOnlineRoom) {
      this.refs.mapFieldGroup.classList.remove('hidden');
      this.refs.mapLockedNote.classList.add('hidden');
      return;
    }
    const canManage = this.canManageCurrentRoom();
    const canEdit = canManage && (this.onlineRoomPhase === 'waiting' || this.onlineRoomPhase === 'match_end');
    this.refs.mapFieldGroup.classList.toggle('hidden', !canEdit);
    this.refs.mapLockedNote.classList.toggle('hidden', canEdit);
    if (!canEdit) {
      this.refs.mapLockedNote.textContent = canManage
        ? "Xaritani faqat o'yin tugagach o'zgartirish mumkin."
        : "Xaritani faqat xona yaratuvchisi yoki do'stini taklif qilgan o'yinchi o'zgartira oladi.";
    }
  }

  private getSpawnForSlot(slot: number): { x: number; y: number; z: number; yaw: number } {
    if (this.gameMode !== 'online' || !this.net.roomCode) {
      return slot === 0 ? this.arena.playerSpawn : this.arena.botSpawn;
    }
    const pInfo = this.roomPlayers.find((p) => p.slot === slot);
    const team: 0 | 1 = pInfo ? pInfo.team : (slot % 2 === 0 ? 0 : 1);
    const base = team === 0 ? this.arena.playerSpawn : this.arena.botSpawn;
    const teammates = this.roomPlayers
      .filter((p) => p.team === team)
      .sort((a, b) => a.slot - b.slot);
    const idx = Math.max(0, teammates.findIndex((p) => p.slot === slot));
    const offsets = [0, -4.2, 4.2];
    let x = base.x + offsets[idx % offsets.length];
    let z = base.z;
    for (let step = 0; step < 10; step++) {
      let blocked = false;
      for (const box of this.arena.colliders) {
        if (box.minY > 1.8 || box.maxY < 0.2) continue;
        if (x + 0.9 > box.minX && x - 0.9 < box.maxX && z + 0.9 > box.minZ && z - 0.9 < box.maxZ) {
          blocked = true;
          break;
        }
      }
      if (!blocked) break;
      x *= 0.82;
      z *= 0.94;
    }
    return { x, y: base.y, z, yaw: base.yaw };
  }

  private syncRemotePlayers(players: RoomPlayerInfo[]): void {
    this.roomPlayers = players;
    const me = players.find((p) => p.slot === this.net.slot);
    if (me) this.myTeam = me.team;
    const isHost = this.net.hostSlot === this.net.slot;

    const activeRemoteSlots = new Set<number>();
    const activeBotSlots = new Set<number>();
    const enemyTargets: RemotePlayer[] = [];
    for (const p of players) {
      if (p.slot === this.net.slot) continue;
      activeRemoteSlots.add(p.slot);
      const existedBefore = this.remotePlayers.has(p.slot);
      let rp = this.remotePlayers.get(p.slot);
      const spawn = this.getSpawnForSlot(p.slot);
      if (!rp) {
        rp = new RemotePlayer();
        rp.slot = p.slot;
        rp.setArena(this.arena);
        rp.reset(spawn);
        rp.group.visible = this.gameMode === 'online';
        this.scene.add(rp.group);
        this.remotePlayers.set(p.slot, rp);
      }
      const isMate = p.team === this.myTeam;
      rp.setTeamVisual(p.team, isMate);
      rp.displayName = p.name;
      rp.hp = p.hp;
      if (!p.alive && rp.alive) {
        rp.markDead();
      } else if (p.alive) {
        rp.alive = true;
        rp.group.visible = this.gameMode === 'online' && this.respawnHideTimer <= 0;
      }
      // No friendly fire: only register enemy players/bots as weapon targets
      if (!isMate) enemyTargets.push(rp);

      // Host simulates headless RivalBot AI for every bot in the room
      if (isHost && p.isBot) {
        activeBotSlots.add(p.slot);
        let ob = this.onlineBots.get(p.slot);
        if (!ob) {
          ob = new RivalBot(this.arena);
          ob.difficulty = this.onlineBotDifficulty;
          ob.reset(spawn);
          // Preserve current world position if host migrated mid-round
          if (existedBefore && this.phase === 'playing') {
            ob.position.copy(rp.position);
            ob.yaw = rp.yaw;
          }
          ob.hp = p.hp;
          ob.alive = p.alive;
          this.onlineBots.set(p.slot, ob);
          // Sync newly spawned mid-round bot immediately to all clients
          if (!existedBefore && this.phase === 'playing' && ob.alive) {
            const camYaw = ob.yaw - Math.PI;
            rp.applyNetworkState(ob.position.x, ob.position.y, ob.position.z, camYaw, 0, false, true, 'rifle');
            this.net.send({
              type: 'bot_state',
              slot: p.slot,
              round: this.roundNumber,
              x: Number(ob.position.x.toFixed(3)),
              y: Number(ob.position.y.toFixed(3)),
              z: Number(ob.position.z.toFixed(3)),
              yaw: Number(camYaw.toFixed(4)),
              pitch: 0,
              weapon: 'rifle',
              crouch: false,
              grounded: true,
            });
          }
        } else {
          ob.difficulty = this.onlineBotDifficulty;
          ob.hp = p.hp;
          if (!p.alive && ob.alive) {
            ob.alive = false;
          } else if (p.alive && !ob.alive) {
            ob.reset(spawn);
          }
        }
      }
    }

    // Remove disconnected players/bots
    for (const [slot, rp] of this.remotePlayers.entries()) {
      if (!activeRemoteSlots.has(slot)) {
        this.scene.remove(rp.group);
        this.remotePlayers.delete(slot);
        this.remoteAlertTimers.delete(slot);
        this.onlineRemotePrevPos.delete(slot);
        this.onlineRemoteVel.delete(slot);
        const lbl = this.remoteLabels.get(slot);
        if (lbl) {
          lbl.root.remove();
          this.remoteLabels.delete(slot);
        }
      }
    }
    for (const slot of Array.from(this.onlineBots.keys())) {
      if (!isHost || !activeBotSlots.has(slot)) {
        this.onlineBots.delete(slot);
      }
    }

    if (this.gameMode === 'online') {
      this.weapons.setTargets(enemyTargets);
    }
    this.renderRoomPlayersPanel();
    this.syncLobbyVisualMode();
    if (this.tabBoardHeld || this.tabBoardToggled) this.renderTabScoreboard();
  }

  private clearRemotePlayers(): void {
    for (const rp of this.remotePlayers.values()) {
      this.scene.remove(rp.group);
    }
    this.remotePlayers.clear();
    this.onlineBots.clear();
    this.onlineRemotePrevPos.clear();
    this.onlineRemoteVel.clear();
    this.remoteAlertTimers.clear();
    for (const lbl of this.remoteLabels.values()) {
      lbl.root.remove();
    }
    this.remoteLabels.clear();
    if (this.gameMode === 'online') {
      this.weapons.setTargets([]);
    }
  }

  private renderRoomList(rooms: RoomSummary[]): void {
    this.roomList = rooms;
    this.refs.mpRoomsTitle.textContent = `XONALAR (${rooms.length})`;
    const listEl = this.refs.mpRoomsList;
    listEl.innerHTML = '';

    if (rooms.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mp-empty';
      empty.textContent = "Hozircha aktiv xona yo'q — birinchi bo'lib yarating!";
      listEl.appendChild(empty);
      return;
    }

    for (const r of rooms) {
      const row = document.createElement('div');
      row.className = 'mp-room-item';

      const meta = document.createElement('div');
      meta.className = 'mp-room-meta';
      const title = document.createElement('div');
      title.className = 'mp-room-title';
      title.textContent = `${r.locked ? '🔒 ' : ''}${r.code} • ${r.hostName}`;
      const sub = document.createElement('div');
      sub.className = 'mp-room-sub';
      const badge = document.createElement('span');
      badge.className = `mp-status-badge ${r.phase === 'waiting' ? 'wait' : 'live'}`;
      badge.textContent = r.phase === 'waiting' ? 'KUTMOQDA' : "O'YINDA";
      const mapSpan = document.createElement('span');
      const botTxt = r.botCount && r.botCount > 0 ? ` • ${r.botCount} BOT` : '';
      mapSpan.textContent = ` ${MAP_NAMES[r.mapId] ?? r.mapId}${botTxt}${r.locked ? ' • PAROLLI' : ''}`;
      sub.append(badge, mapSpan);
      meta.append(title, sub);

      const count = document.createElement('div');
      const full = r.playerCount >= r.maxPlayers;
      count.className = `mp-room-count${full ? ' full' : ''}`;
      count.textContent = `${r.playerCount}/${r.maxPlayers}`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mp-copy-btn';
      btn.textContent = full ? "TO'LA" : 'KIRISH';
      btn.disabled = full || this.net.roomCode === r.code;
      btn.addEventListener('click', () => {
        if (r.locked) {
          this.openPasswordPrompt(r.code);
        } else {
          void this.joinOnlineAction('join_room', r.code);
        }
      });

      row.append(meta, count, btn);
      listEl.appendChild(row);
    }
  }

  private renderRoomPlayersPanel(): void {
    const t0 = this.roomPlayers.filter((p) => p.team === 0);
    const t1 = this.roomPlayers.filter((p) => p.team === 1);
    this.refs.mpRoomMap.textContent = MAP_NAMES[this.currentMapId] ?? this.currentMapId;
    this.refs.mpPlayerCount.textContent = `O'YINCHILAR: ${this.roomPlayers.length}/6 (3v3 • ${this.onlineTargetRounds} GACHA)`;
    this.refs.mpPlayersList.innerHTML = '';

    const buildCol = (label: string, cls: string, members: RoomPlayerInfo[]) => {
      const col = document.createElement('div');
      col.className = `mp-team-col ${cls}`;
      const hdr = document.createElement('div');
      hdr.className = 'mp-team-hdr';
      hdr.textContent = `${label} (${members.length}/3)`;
      col.appendChild(hdr);
      for (let i = 0; i < 3; i++) {
        const p = members[i];
        const card = document.createElement('div');
        if (!p) {
          card.className = 'mp-slot-card empty';
          card.textContent = "BO'SH O'RIN";
          col.appendChild(card);
          continue;
        }
        const isMe = p.slot === this.net.slot;
        const isHost = p.slot === this.net.hostSlot;
        card.className = `mp-slot-card${isMe ? ' me' : ''}`;

        const avatar = document.createElement('div');
        avatar.className = 'mp-slot-avatar';
        avatar.textContent = p.isBot ? 'B' : (p.name.trim()[0] || '?').toUpperCase();

        const meta = document.createElement('div');
        meta.className = 'mp-slot-meta';
        const nm = document.createElement('div');
        nm.className = 'mp-slot-name';
        const nmText = document.createElement('span');
        nmText.className = 'mp-slot-label';
        nmText.textContent = `${isHost ? '★ ' : ''}${p.name}`;
        nm.title = `${isHost ? '★ ' : ''}${p.name}`;
        nm.appendChild(nmText);
        if (p.isBot) {
          const botTag = document.createElement('span');
          botTag.className = 'mp-slot-bot-tag';
          botTag.textContent = 'BOT';
          nm.appendChild(botTag);
        } else {
          const lvlPill = document.createElement('span');
          lvlPill.className = 'mp-lvl-pill';
          lvlPill.textContent = `LVL ${p.level ?? 1}`;
          nm.appendChild(lvlPill);
        }
        const role = document.createElement('div');
        role.className = 'mp-slot-role';
        role.textContent = p.isBot
          ? `AI BOT • ${DIFFICULTIES[this.onlineBotDifficulty].label}`
          : isHost && isMe
            ? 'SIZ • HOST'
            : isHost
              ? 'XONA EGASI'
              : isMe
                ? 'SIZ'
                : "O'YINCHI";
        meta.append(nm, role);

        const sc = document.createElement('div');
        sc.className = 'mp-slot-score';
        sc.textContent = `${p.score} K`;

        card.append(avatar, meta, sc);
        col.appendChild(card);
      }
      return col;
    };

    const vs = document.createElement('div');
    vs.className = 'mp-vs-badge';
    vs.innerHTML = `<div class="mp-vs-main">VS</div><div class="mp-vs-sub">${this.onlineTargetRounds} GACHA</div>`;

    this.refs.mpPlayersList.append(
      buildCol("KO'K JAMOA", 'blue', t0),
      vs,
      buildCol('QIZIL JAMOA', 'red', t1)
    );
    this.updateBotControlsUI();
  }

  private updateBotControlsUI(): void {
    const canManage = this.canManageCurrentRoom();
    this.refs.mpBotPanel.classList.toggle('hidden', !canManage);
    if (!canManage) return;

    const t0 = this.roomPlayers.filter((p) => p.team === 0);
    const t1 = this.roomPlayers.filter((p) => p.team === 1);
    const t0Bots = t0.filter((p) => p.isBot).length;
    const t1Bots = t1.filter((p) => p.isBot).length;

    this.refs.mpBlueBotCount.textContent = `${t0Bots} BOT`;
    this.refs.mpRedBotCount.textContent = `${t1Bots} BOT`;
    this.refs.mpBlueBotMinus.disabled = t0Bots === 0;
    this.refs.mpBlueBotPlus.disabled = t0.length >= 3;
    this.refs.mpRedBotMinus.disabled = t1Bots === 0;
    this.refs.mpRedBotPlus.disabled = t1.length >= 3;

    this.refs.mpBotDiffToggle.querySelectorAll<HTMLButtonElement>('.mp-bdiff-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bdiff === this.onlineBotDifficulty);
    });
  }

  private switchGameMode(mode: 'bot' | 'training' | 'online'): void {
    this.gameMode = mode;
    this.refs.gameModeTabs.querySelectorAll<HTMLButtonElement>('.gmt-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.gm === mode);
    });
    const panelEl = this.refs.overlay.querySelector('.panel');
    panelEl?.classList.toggle('lobby-mode', mode === 'online');

    if (mode === 'online') {
      this.refs.onlineBox.classList.remove('hidden');
      this.refs.onlineBox.classList.toggle('in-room', Boolean(this.net.roomCode));
      this.refs.diffGroup.classList.add('hidden');
      this.refs.trainingCard.classList.add('hidden');
      this.refs.diffLabel.textContent = 'ONLINE';
      this.refs.overlayTag.textContent = 'ONLINE 3V3 • 10 GACHA';
      this.bot.group.visible = false;
      this.trainingRange.setVisible(false);
      this.weapons.infiniteAmmo = false;
      this.refs.botLabel.classList.add('hidden');
      this.weapons.setTargets(Array.from(this.remotePlayers.values()).filter((r) => !r.isTeammate));
      void this.refreshRoomList();
      this.updateMapSelectorVisibility();
      this.updateScoreboard();
      if (!this.onlineMatchActive) {
        this.refs.playBtn.classList.add('hidden');
        this.refs.restartBtn.classList.add('hidden');
        this.refs.lobbyBtn.classList.add('hidden');
      }
      return;
    }

    // Leave current online room cleanly when switching to Bot or Training,
    // while keeping background WebSocket alive for Friends presence & Lobby Invites!
    if (this.net.roomCode) {
      this.net.send({ type: 'leave_room' });
      this.net.roomCode = null;
      this.net.managerSlots = [];
    }
    this.onlineMatchActive = false;
    this.onlineSpectating = false;
    this.onlineRoomPhase = 'waiting';
    this.teamScores = [0, 0];
    this.roomPlayers = [];
    this.clearRemotePlayers();
    this.refs.onlineBox.classList.add('hidden');
    this.refs.onlineBox.classList.remove('in-room');
    this.refs.mpPassPrompt.classList.add('hidden');
    this.refs.mpRoomPill.classList.add('hidden');
    this.refs.mpBotPanel.classList.add('hidden');
    this.refs.mpStartBtn.classList.add('hidden');

    if (mode === 'training') {
      this.refs.diffGroup.classList.add('hidden');
      this.refs.trainingCard.classList.remove('hidden');
      this.refs.diffLabel.textContent = 'TRAINING';
      this.refs.overlayTag.textContent = 'TRAINING • BOTSIZ';
      this.bot.group.visible = false;
      this.refs.botLabel.classList.add('hidden');
      this.weapons.infiniteAmmo = true;
      this.weapons.setTargets(this.trainingTargetsEnabled ? this.trainingRange.targets : []);
      this.refs.playBtn.classList.remove('hidden');
      this.refs.playBtn.textContent = 'TRAINING BOSHLASH';
      this.refs.restartBtn.classList.add('hidden');
    } else {
      this.refs.diffGroup.classList.remove('hidden');
      this.refs.trainingCard.classList.add('hidden');
      this.refs.diffLabel.textContent = DIFFICULTIES[this.bot.difficulty].label;
      this.refs.overlayTag.textContent = '1V1 DUEL • CHEKSIZ';
      this.bot.group.visible = true;
      this.trainingRange.setVisible(false);
      this.weapons.infiniteAmmo = false;
      this.weapons.setTarget(this.bot);
      this.refs.playBtn.classList.remove('hidden');
      this.refs.playBtn.textContent = "O'YNASH";
    }

    this.refs.restartBtn.classList.add('hidden');
    this.refs.lobbyBtn.classList.add('hidden');
    this.tabBoardHeld = false;
    this.tabBoardToggled = false;
    this.syncTabScoreboardVisibility();
    this.stopSpectating();
    this.clearRespawnCurtain();
    this.phase = 'menu';
    this.updateMapSelectorVisibility();
    this.updateScoreboard();
    this.syncLobbyVisualMode();
  }

  private async joinOnlineAction(
    action: 'quick_match' | 'create_room' | 'join_room',
    codeOverride?: string,
    password?: string
  ): Promise<void> {
    this.audio.unlock();
    if (!this.accountManager.account) {
      this.openAuthDialog(false);
      return;
    }
    const rawName = this.refs.playerNameInput.value.trim();
    this.localName = rawName || this.accountManager.account.name || 'SIZ';

    if (action === 'create_room' && this.lobbyIsPrivate) {
      const pw = this.refs.mpCreatePass.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      if (!pw) {
        this.refs.mpStatus.textContent = "Parolli lobbi uchun 1–4 ta harf yoki raqam kiriting!";
        this.refs.mpCreatePass.focus();
        return;
      }
    }

    const code = (codeOverride ?? this.refs.roomCodeInput.value).trim().toUpperCase();
    if (action === 'join_room' && code.length < 4) {
      this.refs.mpStatus.textContent = '4 belgili xona kodini kiriting!';
      return;
    }

    this.refs.mpStatus.textContent = 'Serverga ulanilmoqda...';
    try {
      await this.net.connect();
    } catch {
      this.refs.mpStatus.textContent = 'Server topilmadi! Terminalda "pnpm.cmd run server" ni ishga tushiring.';
      return;
    }

    if (action === 'join_room') {
      this.net.send({
        type: 'join_room',
        code,
        name: this.localName,
        password: password ?? '',
        token: this.accountManager.token ?? '',
      });
    } else if (action === 'create_room') {
      const pw = this.lobbyIsPrivate
        ? this.refs.mpCreatePass.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
        : '';
      this.net.send({
        type: 'create_room',
        name: this.localName,
        mapId: this.currentMapId,
        isPrivate: this.lobbyIsPrivate,
        password: pw,
        token: this.accountManager.token ?? '',
      });
    } else {
      this.net.send({
        type: 'quick_match',
        name: this.localName,
        mapId: this.currentMapId,
        token: this.accountManager.token ?? '',
      });
    }
  }

  private getPlayerNameBySlot(slot: number): string {
    if (slot === this.net.slot) return 'SIZ';
    const found = this.roomPlayers.find((p) => p.slot === slot);
    return found ? found.name : `O'YINCHI ${slot + 1}`;
  }

  private handleServerMessage(msg: ServerMsg): void {
    if (msg.type === 'auth_ok') {
      this.accountManager.applyServerAccount(msg.account);
      this.syncPresenceActivity(true);
      return;
    }

    if (msg.type === 'auth_error') {
      return;
    }

    if (msg.type === 'match_reward') {
      this.accountManager.applyServerAccount(msg.account);
      this.lastMatchReward = msg.reward;
      if (msg.reward.leveledUp) {
        this.audio.playRoundEnd(true);
      }
      if (this.phase === 'match_end') {
        this.renderMatchRewardCard();
      }
      return;
    }

    if (msg.type === 'room_list') {
      this.renderRoomList(msg.rooms);
      return;
    }

    if (msg.type === 'friend_update') {
      if (msg.reason === 'request_received' || msg.reason === 'accepted') {
        this.audio.playSwitch();
      }
      if (msg.reason === 'request_received' && msg.from?.name && this.refs.friendsDialog.open) {
        this.setFriendsStatus(`${msg.from.name} sizga do'stlik so'rovi yubordi!`, 'success');
      } else if (msg.reason === 'accepted' && msg.from?.name && this.refs.friendsDialog.open) {
        this.setFriendsStatus(`${msg.from.name} do'stlik so'rovingizni qabul qildi!`, 'success');
      }
      void this.refreshFriends(true).then(() => {
        if (this.refs.friendsDialog.open && this.activeFriendsTab === 'search') {
          void this.runPlayerSearch();
        }
      });
      return;
    }

    if (msg.type === 'lobby_invite') {
      const invite: LobbyInviteMsg = {
        requestId: msg.requestId,
        roomCode: msg.roomCode,
        mapId: msg.mapId,
        hostName: msg.hostName,
        hostAccountId: msg.hostAccountId,
        hostPlayerCode: msg.hostPlayerCode,
        hostLevel: msg.hostLevel,
        locked: msg.locked,
        playerCount: msg.playerCount,
        maxPlayers: msg.maxPlayers,
        promptText: msg.promptText || "Men bilan o'ynaysizmi?",
        targetInGame: msg.targetInGame,
      };
      this.pendingInvites = [
        invite,
        ...this.pendingInvites.filter((i) => i.roomCode !== invite.roomCode),
      ];
      this.audio.playSwitch();
      this.updateFriendsBadges();
      this.showInviteToast(invite);
      if (this.refs.friendsDialog.open) {
        this.renderFriendsUI();
      }
      return;
    }

    if (msg.type === 'invite_sent') {
      if (msg.cooldownSec && msg.targetAccountId) {
        this.inviteCooldownUntil.set(msg.targetAccountId, Date.now() + msg.cooldownSec * 1000);
      }
      const okMsg = msg.targetInGame
        ? `"Men bilan o'ynaysizmi?" so'rovi o'yindagi do'stingizga yuborildi (Xona: ${msg.roomCode}).`
        : `Chaqiruv yuborildi! Xona kodi: ${msg.roomCode}`;
      this.refs.mpStatus.textContent = okMsg;
      if (this.refs.friendsDialog.open) {
        this.setFriendsStatus(okMsg, 'success');
        this.updateFriendInviteCooldownButtons();
        this.updateActiveDmHeader();
      }
      return;
    }

    if (msg.type === 'invite_reply') {
      this.audio.playSwitch();
      const text = `${msg.fromName}: "${msg.replyText}"`;
      this.refs.mpStatus.textContent = text;
      this.showReplyToast(
        "DO'ST JAVOBI",
        text,
        msg.reply === 'wait' ? 'ok' : 'muted',
        9
      );
      if (this.refs.friendsDialog.open) {
        this.setFriendsStatus(text, msg.reply === 'wait' ? 'success' : '');
      }
      return;
    }

    if (msg.type === 'invite_declined') {
      const decMsg = `${msg.fromName}: "Yo'q, hozir emas"`;
      this.refs.mpStatus.textContent = decMsg;
      this.showReplyToast("DO'ST JAVOBI", decMsg, 'muted', 7);
      if (this.refs.friendsDialog.open) {
        this.setFriendsStatus(decMsg);
      }
      return;
    }

    if (msg.type === 'dm_message') {
      const dm = msg.message;
      const myId = this.accountManager.account?.id;
      const peerId = dm.senderId === myId ? dm.recipientId : dm.senderId;
      const list = this.dmHistory.get(peerId) ?? [];
      if (!list.some((x) => x.id === dm.id)) {
        list.push(dm);
        if (list.length > 80) list.shift();
        this.dmHistory.set(peerId, list);
      }
      if (this.refs.friendsDialog.open && this.activeDmFriend?.id === peerId) {
        this.renderActiveDmMessages();
      } else if (dm.senderId !== myId) {
        this.dmUnreadByFriend.set(peerId, (this.dmUnreadByFriend.get(peerId) ?? 0) + 1);
        this.updateFriendsBadges();
        this.audio.playSwitch();
        this.showReplyToast(
          `XABAR • ${dm.senderName}`,
          dm.body.length > 70 ? `${dm.body.slice(0, 70)}...` : dm.body,
          'ok',
          6
        );
        if (this.refs.friendsDialog.open) {
          this.renderFriendsUI();
        }
      }
      return;
    }

    if (msg.type === 'room_chat_msg') {
      this.roomChatHistory.push(msg.message);
      if (this.roomChatHistory.length > 40) this.roomChatHistory.shift();
      this.renderRoomChatList();
      if (this.gameMode === 'online' && this.onlineMatchActive && this.phase !== 'menu') {
        this.pushHudChatMessage(msg.message);
      }
      return;
    }

    if (msg.type === 'error') {
      if (msg.code === 'RATE_LIMITED' && msg.scope === 'invite' && msg.targetAccountId && msg.retryAfterSec) {
        this.inviteCooldownUntil.set(msg.targetAccountId, Date.now() + msg.retryAfterSec * 1000);
        if (this.refs.friendsDialog.open) {
          this.updateFriendInviteCooldownButtons();
          this.updateActiveDmHeader();
        }
      }
      this.refs.mpStatus.textContent = msg.message;
      if (this.refs.friendsDialog.open) {
        this.setFriendsStatus(msg.message, 'error');
      } else if (msg.code === 'CHAT_RATE_LIMITED' || msg.code === 'RATE_LIMITED') {
        this.showReplyToast('CHEKLOV', msg.message, 'muted', 4);
      }
      if (msg.code === 'BAD_PASSWORD' && msg.roomCode) {
        this.openPasswordPrompt(msg.roomCode);
      }
      return;
    }

    if (msg.type === 'room_joined') {
      if (this.gameMode !== 'online') {
        this.enterOnlineModeForRoom();
      }
      this.pendingLockedRoomCode = '';
      this.refs.mpPassPrompt.classList.add('hidden');
      this.onlineRoomPhase = msg.phase;
      this.onlineTargetRounds = msg.targetRounds || 10;
      if (msg.botDifficulty) this.onlineBotDifficulty = msg.botDifficulty;
      this.teamScores = [msg.teamScores[0], msg.teamScores[1]];
      if (msg.round) this.roundNumber = msg.round;
      this.roomChatHistory = Array.isArray(msg.chatHistory) ? [...msg.chatHistory] : [];
      this.renderRoomChatList();
      this.refs.hudChatFeed.innerHTML = '';
      if (isValidMapId(msg.mapId) && msg.mapId !== this.currentMapId) {
        this.switchMap(msg.mapId, false);
      }
      this.refs.onlineBox.classList.add('in-room');
      this.refs.mpRoomPill.classList.remove('hidden');
      this.refs.mpRoomCode.textContent = msg.code;
      this.refs.mpRoomMap.textContent = MAP_NAMES[msg.mapId] ?? msg.mapId;
      this.refs.mpRoomLock.classList.toggle('hidden', !msg.locked);
      this.syncRemotePlayers(msg.players);
      if (msg.phase !== 'waiting') {
        this.onlineMatchActive = true;
        this.phase = msg.phase;
        const me = msg.players.find((p) => p.slot === this.net.slot);
        this.onlineSpectating = Boolean(me && !me.alive);
        if (this.onlineSpectating) {
          this.spectateDelayTimer = 0;
          this.spectateSnapCam = true;
          this.weapons.setViewVisible(false);
        }
      }
      this.updateRoomLobbyControls(msg.phase, msg.hostSlot, msg.players);
      this.updateMapSelectorVisibility();
      this.updateScoreboard();
      this.renderRoomList(this.roomList);
      return;
    }

    if (msg.type === 'room_update') {
      this.onlineRoomPhase = msg.phase;
      this.onlineTargetRounds = msg.targetRounds || 10;
      if (msg.botDifficulty) this.onlineBotDifficulty = msg.botDifficulty;
      this.teamScores = [msg.teamScores[0], msg.teamScores[1]];
      if (msg.round) this.roundNumber = msg.round;
      if (isValidMapId(msg.mapId) && msg.mapId !== this.currentMapId) {
        this.switchMap(msg.mapId, false);
      }
      this.refs.mpRoomLock.classList.toggle('hidden', !msg.locked);
      this.syncRemotePlayers(msg.players);
      this.updateRoomLobbyControls(msg.phase, msg.hostSlot, msg.players);
      this.updateMapSelectorVisibility();
      this.updateScoreboard();
      return;
    }

    if (msg.type === 'map_changed') {
      if (isValidMapId(msg.mapId)) {
        this.switchMap(msg.mapId, false);
        this.refs.mpRoomMap.textContent = MAP_NAMES[msg.mapId] ?? msg.mapId;
      }
      return;
    }

    if (msg.type === 'round_start') {
      if (msg.round === 1) {
        this.lastMatchReward = null;
        this.refs.matchRewardCard.classList.add('hidden');
      }
      if (isValidMapId(msg.mapId) && msg.mapId !== this.currentMapId) {
        this.switchMap(msg.mapId, false);
      }
      this.onlineMatchActive = true;
      this.onlineRoomPhase = 'countdown';
      this.onlineTargetRounds = msg.targetRounds || 10;
      if (msg.botDifficulty) this.onlineBotDifficulty = msg.botDifficulty;
      this.teamScores = [msg.teamScores[0], msg.teamScores[1]];
      this.onlineSpectating = !msg.aliveSlots.includes(this.net.slot);
      this.stopSpectating();
      if (this.onlineSpectating) {
        this.spectateDelayTimer = 0;
      }
      this.roundNumber = msg.round;
      this.playerScore = this.teamScores[0];
      this.botScore = this.teamScores[1];
      this.opponentName = this.myTeam === 0 ? 'QIZIL JAMOA' : "KO'K JAMOA";

      this.onlineRemotePrevPos.clear();
      this.onlineRemoteVel.clear();
      this.syncRemotePlayers(msg.players);
      for (const [slot, rp] of this.remotePlayers.entries()) {
        rp.reset(this.getSpawnForSlot(slot));
        rp.group.visible = true;
      }
      for (const [slot, ob] of this.onlineBots.entries()) {
        ob.difficulty = this.onlineBotDifficulty;
        ob.reset(this.getSpawnForSlot(slot));
      }

      const mySpawn = this.getSpawnForSlot(this.net.slot);
      this.playerHp = this.onlineSpectating ? 0 : this.playerMaxHp;
      this.player.respawn(mySpawn);
      this.weapons.resetForRound();
      this.weapons.setViewVisible(!this.onlineSpectating);
      this.refs.scopeOverlay.classList.add('hidden');
      this.refs.crosshair.classList.toggle('hidden', this.onlineSpectating);
      this.effects.clear();
      this.refs.damageLayer.innerHTML = '';
      this.phase = 'countdown';
      this.phaseTimer = msg.countdownMs / 1000;
      this.lastCountdownInt = -1;
      this.refs.mpStartBtn.classList.add('hidden');
      this.refs.mpSwitchTeamBtn.classList.add('hidden');
      this.refs.playBtn.classList.remove('hidden');
      this.refs.playBtn.textContent = "O'YINGA KIRISH";
      this.refs.mpStatus.textContent = `Raund ${msg.round} boshlanmoqda!`;
      this.updateMapSelectorVisibility();
      this.updateHpHud();
      this.updateScoreboard();
      this.syncHudChatVisibility();
      this.syncPresenceActivity();
      this.clearRespawnCurtain();
      this.showBanner(
        this.onlineSpectating ? 'KUZATISH' : '3',
        this.onlineSpectating ? 'Keyingi raundda kirasiz' : `RAUND ${this.roundNumber}`,
        ''
      );
      return;
    }

    if (msg.type === 'fight') {
      this.onlineRoomPhase = 'playing';
      this.phase = 'playing';
      this.updateMapSelectorVisibility();
      this.audio.playCountdown(true);
      this.showBanner(this.onlineSpectating ? 'KUZATISH' : 'FIGHT!', '', 'win');
      setTimeout(() => {
        if (this.phase === 'playing') this.hideBanner();
      }, this.onlineSpectating ? 950 : 550);
      return;
    }

    if (msg.type === 'opp_state') {
      // Ignore stale position packets from previous rounds or during countdown freeze
      if (this.phase !== 'playing') return;
      if (msg.round !== undefined && msg.round !== this.roundNumber) return;
      let rp = this.remotePlayers.get(msg.slot);
      if (!rp) {
        rp = new RemotePlayer();
        rp.slot = msg.slot;
        rp.setArena(this.arena);
        const info = this.roomPlayers.find((p) => p.slot === msg.slot);
        const team: 0 | 1 = info ? info.team : (msg.slot % 2 === 0 ? 0 : 1);
        rp.setTeamVisual(team, team === this.myTeam);
        rp.reset(this.getSpawnForSlot(msg.slot));
        rp.displayName = this.getPlayerNameBySlot(msg.slot);
        rp.group.visible = this.respawnHideTimer <= 0;
        this.scene.add(rp.group);
        this.remotePlayers.set(msg.slot, rp);
        this.weapons.setTargets(Array.from(this.remotePlayers.values()).filter((r) => !r.isTeammate));
      }
      rp.applyNetworkState(msg.x, msg.y, msg.z, msg.yaw, msg.pitch, msg.crouch, msg.grounded, msg.weapon);
      return;
    }

    if (msg.type === 'opp_shot') {
      this.remoteAlertTimers.set(msg.slot, 0.55);
      this.botAlertTimer = 0.55;
      const fromVec = new THREE.Vector3(msg.from[0], msg.from[1], msg.from[2]);
      const toVec = new THREE.Vector3(msg.to[0], msg.to[1], msg.to[2]);
      const shooterDist = this.camera.position.distanceTo(fromVec);
      const shooterPan = this.computeStereoPan(fromVec);
      this.audio.playBotShot(shooterDist, shooterPan);
      this.triggerBulletFlybyAudio(
        fromVec,
        toVec,
        msg.weapon === 'sniper' ? 370 : msg.weapon === 'shotgun' ? 195 : 265,
        msg.weapon === 'sniper'
      );
      const shotDelta = new THREE.Vector3().subVectors(toVec, fromVec);
      const shotDist = shotDelta.length();
      let remoteSurfaceHit: ReturnType<typeof raycastWorld> = null;
      if (shotDist > 0.2) {
        const shotDir = shotDelta.clone().divideScalar(shotDist);
        const wHit = raycastWorld(
          fromVec,
          shotDir,
          shotDist + 0.35,
          this.arena.colliders,
          this.arena.ramps,
          this.arena.floorMaterial
        );
        if (wHit && Math.abs(wHit.distance - shotDist) < 0.7) {
          remoteSurfaceHit = wHit;
        }
      }
      this.effects.spawnTracer(fromVec, toVec, msg.color, msg.thickness, msg.life, {
        weapon: msg.weapon,
        onArrive: remoteSurfaceHit
          ? () => {
              const sDir = shotDelta.lengthSq() > 0.01 ? shotDelta.clone().normalize() : undefined;
              this.effects.spawnSurfaceImpact(
                remoteSurfaceHit.point,
                remoteSurfaceHit.normal,
                remoteSurfaceHit.material,
                sDir,
                msg.weapon === 'sniper' ? 1.15 : 0.78
              );
              this.audio.playSurfaceImpact(
                remoteSurfaceHit.material,
                this.camera.position.distanceTo(remoteSurfaceHit.point)
              );
            }
          : undefined,
      });
      return;
    }

    if (msg.type === 'opp_grenade') {
      this.weapons.spawnRemoteGrenade(msg.pos, msg.vel);
      return;
    }

    if (msg.type === 'opp_hp') {
      const rp = this.remotePlayers.get(msg.slot);
      if (rp) rp.hp = msg.hp;
      const ob = this.onlineBots.get(msg.slot);
      if (ob) ob.hp = msg.hp;
      const pInfo = this.roomPlayers.find((p) => p.slot === msg.slot);
      if (pInfo) pInfo.hp = msg.hp;
      if (this.tabBoardHeld || this.tabBoardToggled) this.renderTabScoreboard();
      return;
    }

    if (msg.type === 'player_killed') {
      if (msg.players) {
        this.roomPlayers = msg.players;
        const meInfo = msg.players.find((p) => p.slot === this.net.slot);
        if (meInfo) this.myTeam = meInfo.team;
        // Keep every teammate/enemy alive & team state authoritatively synced for spectating!
        for (const p of msg.players) {
          if (p.slot === this.net.slot) continue;
          let rp = this.remotePlayers.get(p.slot);
          if (!rp) {
            rp = new RemotePlayer();
            rp.slot = p.slot;
            rp.setArena(this.arena);
            rp.reset(this.getSpawnForSlot(p.slot));
            rp.group.visible = this.gameMode === 'online';
            this.scene.add(rp.group);
            this.remotePlayers.set(p.slot, rp);
          }
          rp.setTeamVisual(p.team, p.team === this.myTeam);
          rp.displayName = p.name;
          rp.hp = p.hp;
          if (!p.alive && rp.alive) {
            rp.markDead();
          } else if (p.alive) {
            rp.alive = true;
            rp.group.visible = true;
          }
        }
      }
      const killerName = this.getPlayerNameBySlot(msg.killerSlot);
      const victimName = this.getPlayerNameBySlot(msg.victimSlot);
      const localWon = msg.killerSlot === this.net.slot;
      this.pushKillFeedNames(killerName, victimName, localWon, msg.weapon, msg.headshot);
      if (msg.victimSlot === this.net.slot) {
        this.onlineSpectating = true;
        this.spectateDelayTimer = 0.65;
        this.spectateSlot = null;
        this.spectateSnapCam = true;
        this.weapons.clearInput();
        this.weapons.setViewVisible(false);
        this.player.startDeathFall(
          this.hasLastKillSourcePos ? this.lastKillSourcePos : undefined,
          this.hasLastKillShotDir ? this.lastKillShotDir : undefined,
          msg.headshot
        );
        this.refs.crosshair.classList.add('hidden');
        this.refs.scopeOverlay.classList.add('hidden');
      } else {
        this.remotePlayers.get(msg.victimSlot)?.markDead();
        const ob = this.onlineBots.get(msg.victimSlot);
        if (ob) {
          ob.alive = false;
          ob.hp = 0;
        }
        if (this.spectateSlot === msg.victimSlot) {
          this.spectateSlot = null;
          this.spectateSnapCam = true;
        }
      }
      this.renderRoomPlayersPanel();
      if (this.tabBoardHeld || this.tabBoardToggled) this.renderTabScoreboard();
      return;
    }

    if (msg.type === 'you_hit') {
      this.playerHp = msg.hp;
      this.damageFlashTimer = msg.headshot ? 0.42 : 0.3;
      this.player.addCameraShake(msg.headshot ? 0.42 : 0.24);
      this.audio.playPlayerHurt();
      this.updateHpHud();
      if (msg.fromPos) {
        const src = new THREE.Vector3(msg.fromPos[0], msg.fromPos[1], msg.fromPos[2]);
        this.lastKillSourcePos.copy(src);
        this.hasLastKillSourcePos = true;
        this.lastKillShotDir.subVectors(this.player.position, src).normalize();
        this.hasLastKillShotDir = true;
        this.showDamageDirection(src);
      }
      return;
    }

    if (msg.type === 'round_end') {
      this.teamScores = [msg.teamScores[0], msg.teamScores[1]];
      this.onlineTargetRounds = msg.targetRounds || 10;
      const myTeamWon = msg.winnerTeam === this.myTeam;
      this.playerScore = this.teamScores[0];
      this.botScore = this.teamScores[1];
      this.lastKillWeapon = msg.weapon;
      this.lastKillHeadshot = msg.headshot;
      this.audio.playRoundEnd(myTeamWon);
      this.updateScoreboard();
      this.weapons.clearInput();
      if (this.tabBoardHeld || this.tabBoardToggled) this.renderTabScoreboard();

      const winnerLabel = msg.winnerTeam === 0 ? "KO'K JAMOA" : 'QIZIL JAMOA';
      const detail = msg.headshot ? `${msg.weapon} • HEADSHOT` : msg.weapon;
      if (msg.matchOver) {
        this.onlineRoomPhase = 'match_end';
        this.phase = 'match_end';
        this.phaseTimer = 2.6;
        this.updateMapSelectorVisibility();
        this.refs.mpSwitchTeamBtn.classList.remove('hidden');
        this.showBanner(
          myTeamWon ? "G'ALABA!" : "MAG'LUBIYAT",
          `${winnerLabel} • ${this.teamScores[0]} - ${this.teamScores[1]}`,
          myTeamWon ? 'win' : 'lose'
        );
      } else {
        this.onlineRoomPhase = 'round_end';
        this.phase = 'round_end';
        this.phaseTimer = 2.8;
        this.showBanner(
          myTeamWon ? 'RAUND JAMOANGIZNIKI!' : `${winnerLabel} YUTDI`,
          `${detail} • ${this.teamScores[0]} - ${this.teamScores[1]}`,
          myTeamWon ? 'win' : 'lose'
        );
      }
      return;
    }

    if (msg.type === 'room_closed') {
      this.handleRoomClosed(msg.message || "Xona yaratuvchisi chiqib ketdi — xona yopildi.");
      return;
    }

    if (msg.type === 'opponent_left') {
      this.onlineMatchActive = false;
      this.onlineSpectating = false;
      this.onlineRoomPhase = 'waiting';
      this.phase = 'menu';
      this.exitPlaySession();
      this.refs.mpStatus.textContent = msg.message;
      this.refs.playBtn.classList.add('hidden');
      this.updateMapSelectorVisibility();
      this.syncLobbyVisualMode();
    }
  }

  private handleRoomClosed(message: string): void {
    this.net.roomCode = null;
    this.net.managerSlots = [];
    this.onlineMatchActive = false;
    this.onlineSpectating = false;
    this.onlineRoomPhase = 'waiting';
    this.teamScores = [0, 0];
    this.roomPlayers = [];
    this.roomChatHistory = [];
    this.clearRemotePlayers();

    // Release pointer lock / touch session cleanly without re-sending leave_room
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.unlockGameKeyboard();
    this.hideRelockPrompt();
    this.hideBanner();
    this.closeHudChat();
    this.tabBoardHeld = false;
    this.tabBoardToggled = false;
    this.syncTabScoreboardVisibility();
    this.stopSpectating();
    this.clearRespawnCurtain();
    this.player.clearInputs();
    this.weapons.clearInput();
    this.player.resetCameraFov();
    this.weapons.clearGrenades();
    this.weapons.setViewVisible(false);
    this.effects.clear();
    this.refs.damageLayer.innerHTML = '';
    this.refs.killFeed.innerHTML = '';
    this.refs.hudChatFeed.innerHTML = '';
    this.lastMatchReward = null;
    this.refs.matchRewardCard.classList.add('hidden');
    this.refs.statsRow.classList.add('hidden');
    this.refs.botLabel.classList.add('hidden');
    this.refs.restartBtn.classList.add('hidden');
    this.refs.lobbyBtn.classList.add('hidden');
    this.refs.playBtn.classList.add('hidden');
    this.refs.scopeOverlay.classList.add('hidden');
    this.refs.pauseBtn.classList.add('hidden');
    this.touch.setVisible(false);
    document.body.classList.remove('touch-active');

    this.refs.onlineBox.classList.remove('in-room');
    this.refs.mpRoomPill.classList.add('hidden');
    this.refs.mpBotPanel.classList.add('hidden');
    this.refs.mpStartBtn.classList.add('hidden');
    this.refs.mpStatus.textContent = message;

    this.isLocked = false;
    this.phase = 'menu';
    this.refs.hud.classList.add('hidden');
    this.refs.worldUi.classList.add('hidden');
    this.refs.overlay.classList.remove('hidden');
    this.syncHudChatVisibility();
    this.syncPresenceActivity();
    this.updateMapSelectorVisibility();
    this.updateScoreboard();
    this.switchMenuTab('play');
    this.showReplyToast('XONA YOPILDI', message, 'muted', 6);
    void this.refreshRoomList();
  }

  private updateRoomLobbyControls(phase: string, _hostSlot: number, players: RoomPlayerInfo[]): void {
    const canManage = this.canManageCurrentRoom();
    const c0 = players.filter((p) => p.team === 0).length;
    const c1 = players.filter((p) => p.team === 1).length;
    const readyTeams = c0 >= 1 && c1 >= 1;
    this.refs.mpSwitchTeamBtn.classList.toggle('hidden', phase !== 'waiting' && phase !== 'match_end');
    this.updateBotControlsUI();
    if (phase === 'waiting') {
      this.refs.mpStartBtn.classList.toggle('hidden', !(canManage && readyTeams));
      this.refs.playBtn.classList.add('hidden');
      this.refs.mpStatus.textContent = !readyTeams
        ? canManage
          ? `Do'st chaqiring yoki "+1 BOT" tugmasi bilan bot qo'shing (KO'K ${c0}/3 • QIZIL ${c1}/3).`
          : `Xona egasi o'yinchilar/botlarni sozlamoqda (KO'K ${c0}/3 • QIZIL ${c1}/3)...`
        : canManage
          ? `3v3 tayyor (KO'K ${c0} vs QIZIL ${c1})! "O'YINNI BOSHLASH" tugmasini bosing.`
          : `KO'K ${c0} vs QIZIL ${c1} tayyor! Xona egasi boshlashi kutilmoqda...`;
    } else {
      this.refs.mpStartBtn.classList.add('hidden');
      this.onlineMatchActive = true;
      this.refs.playBtn.classList.remove('hidden');
      this.refs.playBtn.textContent = this.phase !== 'menu' ? 'DAVOM ETISH' : "O'YINGA KIRISH";
    }
  }

  private activateTouchUi(): void {
    this.refs.pauseBtn.classList.remove('hidden');
    document.body.classList.add('touch-active');
    this.touch.setVisible(true);
  }

  private tryLockLandscapeOnly(): void {
    try {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      orient?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Orientation lock unsupported (e.g., iOS Safari)
    }
  }

  private requestLandscapeFullscreen(): Promise<boolean> {
    try {
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (this.isFullscreenActive()) {
        this.tryLockLandscapeOnly();
        return Promise.resolve(true);
      }
      const fsPromise = docEl.requestFullscreen?.() ?? docEl.webkitRequestFullscreen?.();
      if (fsPromise && typeof (fsPromise as Promise<void>).then === 'function') {
        return (fsPromise as Promise<void>)
          .then(() => {
            this.tryLockLandscapeOnly();
            setTimeout(this.onResize, 120);
            return true;
          })
          .catch(() => {
            this.tryLockLandscapeOnly();
            return this.isFullscreenActive();
          });
      }
      this.tryLockLandscapeOnly();
      return Promise.resolve(this.isFullscreenActive());
    } catch {
      return Promise.resolve(false);
    }
  }

  private initMobileFullscreen(): void {
    if (!this.useTouch()) return;
    if (this.isFullscreenActive()) {
      this.tryLockLandscapeOnly();
      return;
    }
    if (!this.isFullscreenSupported()) {
      // iPhone Safari does not support Web Fullscreen or orientation.lock();
      // show sleek rotate-to-landscape & Home Screen Fullscreen guide while in portrait
      this.tryLockLandscapeOnly();
      const vp = this.getViewportSize();
      if (this.isIOS && vp.h > vp.w) {
        this.showRelockPrompt('ios');
      }
      return;
    }
    // Attempt immediate silent fullscreen + landscape (succeeds automatically in PWA / WebView);
    // if mobile browser blocks auto-fullscreen without a tap, immediately show the 1-tap Fullscreen gate!
    void this.requestLandscapeFullscreen().then((entered) => {
      if (!entered && !this.isFullscreenActive() && this.useTouch()) {
        this.showRelockPrompt('launch');
      }
    });
  }

  private getKeyboardApi(): NavigatorKeyboardLock | null {
    const nav = navigator as Navigator & { keyboard?: NavigatorKeyboardLock };
    return nav.keyboard ?? null;
  }

  private isKeyboardLockSupported(): boolean {
    return typeof this.getKeyboardApi()?.lock === 'function';
  }

  private lockGameKeyboard(): void {
    if (this.useTouch() || !this.isFullscreenActive()) return;
    try {
      const kb = this.getKeyboardApi();
      kb?.lock?.(GAME_LOCKED_KEYS)?.catch(() => {});
    } catch {
      // Ignore if unsupported or blocked by document policy
    }
  }

  private unlockGameKeyboard(): void {
    try {
      this.getKeyboardApi()?.unlock?.();
    } catch {
      // Ignore
    }
  }

  private requestDesktopFullscreen(): Promise<boolean> {
    try {
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (this.isFullscreenActive()) return Promise.resolve(true);
      const fsPromise = docEl.requestFullscreen?.() ?? docEl.webkitRequestFullscreen?.();
      if (fsPromise && typeof (fsPromise as Promise<void>).then === 'function') {
        return (fsPromise as Promise<void>)
          .then(() => {
            setTimeout(this.onResize, 120);
            return true;
          })
          .catch(() => this.isFullscreenActive());
      }
      return Promise.resolve(this.isFullscreenActive());
    } catch {
      return Promise.resolve(false);
    }
  }

  private requestDesktopPointerLock(): void {
    try {
      const el = this.renderer.domElement as HTMLCanvasElement & {
        requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
      };
      const pl = el.requestPointerLock({ unadjustedMovement: true });
      if (pl && typeof (pl as Promise<void>).catch === 'function') {
        (pl as Promise<void>).catch(() => {
          try {
            const retry = el.requestPointerLock();
            if (retry && typeof (retry as Promise<void>).catch === 'function') {
              (retry as Promise<void>).catch(() => {});
            }
          } catch {
            // Ignore
          }
        });
      }
    } catch {
      // Fallback to standard pointer lock if options object isn't supported
      try {
        const retry = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | void;
        if (retry && typeof (retry as Promise<void>).catch === 'function') {
          (retry as Promise<void>).catch(() => {});
        }
      } catch {
        // Fallback smoothly to touch mode if Pointer Lock is unsupported
        this.isTouchHardware = true;
        this.isLocked = true;
        this.refs.overlay.classList.add('hidden');
        this.refs.hud.classList.remove('hidden');
        this.refs.worldUi.classList.remove('hidden');
        this.activateTouchUi();
      }
    }
  }

  private enterPlaySession(): void {
    this.httpPingTimer = 0;
    this.syncHudChatVisibility();
    if (this.useTouch()) {
      this.isLocked = true;
      this.lobbyStage.group.visible = false;
      document.body.classList.remove('pubg-lobby', 'lobby-drawer-open');
      this.hideRelockPrompt();
      this.refs.overlay.classList.add('hidden');
      this.refs.hud.classList.remove('hidden');
      this.refs.worldUi.classList.remove('hidden');
      this.activateTouchUi();
      // Auto-enter fullscreen + lock to landscape orientation on Android Chrome/Edge
      this.requestLandscapeFullscreen();
    } else {
      document.body.classList.remove('touch-active');
      this.touch.setVisible(false);
      this.touch.clearHudElementStyles();
      this.refs.pauseBtn.classList.add('hidden');
      // MDN/Chromium rule: call requestPointerLock() FIRST synchronously inside the click gesture,
      // because requestFullscreen() consumes transient user activation and would otherwise block Pointer Lock!
      this.requestDesktopPointerLock();
      if (this.isKeyboardLockSupported() && this.isFullscreenSupported()) {
        if (this.isFullscreenActive()) {
          this.lockGameKeyboard();
        } else {
          void this.requestDesktopFullscreen().then((enteredFs) => {
            if (enteredFs && !this.useTouch() && this.isLocked && this.phase !== 'menu') {
              this.lockGameKeyboard();
            }
          });
        }
      }
    }
  }

  private exitPlaySession(): void {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
      return;
    }
    this.isLocked = false;
    this.handleSessionPaused();
  }

  private readonly onPlayClick = (): void => {
    this.audio.unlock();
    if (!this.accountManager.account) {
      this.openAuthDialog(false);
      return;
    }
    if (this.gameMode === 'online') {
      if (this.phase === 'match_end') {
        this.net.send({ type: 'rematch' });
        this.refs.overlaySubtitle.textContent = 'Raqibning tasdiqlashi kutilmoqda...';
        return;
      }
      if (this.onlineMatchActive) {
        this.enterPlaySession();
      }
      return;
    }
    if (this.gameMode === 'training') {
      if (this.phase === 'menu' || this.phase === 'match_end') {
        this.startTrainingSession();
      }
      this.enterPlaySession();
      return;
    }
    if (this.phase === 'menu' || this.phase === 'match_end') {
      this.startNewMatch();
    }
    this.enterPlaySession();
  };

  private readonly onRestartClick = (): void => {
    this.audio.unlock();
    if (this.gameMode === 'online') {
      this.net.send({ type: 'rematch' });
      return;
    }
    if (this.gameMode === 'training') {
      this.startTrainingSession();
      this.enterPlaySession();
      return;
    }
    this.startNewMatch();
    this.enterPlaySession();
  };

  private readonly onLobbyClick = (): void => {
    this.audio.unlock();
    this.returnToLobby();
  };

  private returnToLobby(): void {
    this.unlockGameKeyboard();
    if (!this.useTouch() && this.isFullscreenActive()) {
      try {
        document.exitFullscreen?.().catch(() => {});
      } catch {
        // Ignore
      }
    }
    this.hideRelockPrompt();
    this.hideBanner();
    this.tabBoardHeld = false;
    this.tabBoardToggled = false;
    this.syncTabScoreboardVisibility();
    this.stopSpectating();
    this.clearRespawnCurtain();
    this.player.clearInputs();
    this.weapons.clearInput();
    this.player.resetCameraFov();
    this.weapons.clearGrenades();
    this.weapons.setViewVisible(false);
    this.effects.clear();
    this.refs.damageLayer.innerHTML = '';
    this.refs.killFeed.innerHTML = '';
    this.lastMatchReward = null;
    this.refs.matchRewardCard.classList.add('hidden');
    this.refs.statsRow.classList.add('hidden');
    this.refs.botLabel.classList.add('hidden');
    this.refs.restartBtn.classList.add('hidden');
    this.refs.lobbyBtn.classList.add('hidden');
    this.refs.scopeOverlay.classList.add('hidden');
    this.refs.pauseBtn.classList.add('hidden');
    this.touch.setVisible(false);
    document.body.classList.remove('touch-active');

    if (this.gameMode === 'online' && this.net.roomCode) {
      this.net.send({ type: 'leave_room' });
      this.net.roomCode = null;
      this.net.managerSlots = [];
      this.onlineMatchActive = false;
      this.onlineSpectating = false;
      this.onlineRoomPhase = 'waiting';
      this.teamScores = [0, 0];
      this.roomPlayers = [];
      this.clearRemotePlayers();
      this.refs.onlineBox.classList.remove('in-room');
      this.refs.mpRoomPill.classList.add('hidden');
      this.refs.mpBotPanel.classList.add('hidden');
      this.refs.mpStartBtn.classList.add('hidden');
      this.refs.mpStatus.textContent = "Lobbyga qaytdingiz — xona yarating yoki ro'yxatdan tanlang";
      this.refs.playBtn.classList.add('hidden');
      void this.refreshRoomList();
    } else if (this.gameMode === 'training') {
      this.refs.diffGroup.classList.add('hidden');
      this.refs.trainingCard.classList.remove('hidden');
      this.refs.overlayTag.textContent = 'TRAINING • BOTSIZ';
      this.refs.playBtn.classList.remove('hidden');
      this.refs.playBtn.textContent = 'TRAINING BOSHLASH';
    } else {
      this.refs.diffGroup.classList.remove('hidden');
      this.refs.trainingCard.classList.add('hidden');
      this.refs.overlayTag.textContent = '1V1 DUEL • CHEKSIZ';
      this.refs.playBtn.classList.remove('hidden');
      this.refs.playBtn.textContent = "O'YNASH";
    }

    this.isLocked = false;
    this.phase = 'menu';
    this.roomChatHistory = [];
    this.refs.hudChatFeed.innerHTML = '';
    this.syncHudChatVisibility();
    this.syncPresenceActivity();
    this.refs.hud.classList.add('hidden');
    this.refs.worldUi.classList.add('hidden');
    this.refs.overlay.classList.remove('hidden');
    this.updateMapSelectorVisibility();
    this.updateScoreboard();
    this.switchMenuTab('play');
  }

  private startTrainingSession(): void {
    this.playerHp = this.playerMaxHp;
    this.trainingKills = 0;
    this.trainingHealTimer = 0;
    this.totalHeadshots = 0;
    this.totalDamage = 0;
    this.lastMatchReward = null;
    this.refs.matchRewardCard.classList.add('hidden');
    this.hasLastKillShotDir = false;
    this.hasLastKillSourcePos = false;
    this.weapons.infiniteAmmo = true;
    this.weapons.resetMatchStats();
    this.weapons.resetForRound();
    this.weapons.setViewVisible(true);
    this.refs.scopeOverlay.classList.add('hidden');
    this.refs.crosshair.classList.remove('hidden');
    this.effects.clear();
    this.refs.damageLayer.innerHTML = '';
    this.refs.killFeed.innerHTML = '';

    this.player.respawn(this.arena.playerSpawn);
    this.bot.group.visible = false;
    this.refs.botLabel.classList.add('hidden');
    this.trainingRange.placeForArena(this.arena);
    this.trainingRange.setVisible(this.trainingTargetsEnabled);
    this.trainingRange.resetAll();
    this.weapons.setTargets(this.trainingTargetsEnabled ? this.trainingRange.targets : []);

    this.phase = 'playing';
    this.syncHudChatVisibility();
    this.syncPresenceActivity();
    this.updateHpHud();
    this.updateScoreboard();
    this.showBanner(
      'TRAINING',
      this.trainingTargetsEnabled
        ? "BOTSIZ • 4 TA NISHON • CHEKSIZ O'Q"
        : "BOTSIZ • ERKIN MASHQ • CHEKSIZ O'Q",
      'win'
    );
    setTimeout(() => {
      if (this.phase === 'playing' && this.gameMode === 'training') this.hideBanner();
    }, 1150);
  }

  private startNewMatch(): void {
    this.playerScore = 0;
    this.botScore = 0;
    this.roundNumber = 1;
    this.totalHeadshots = 0;
    this.totalDamage = 0;
    this.lastMatchReward = null;
    this.refs.matchRewardCard.classList.add('hidden');
    this.weapons.resetMatchStats();
    this.refs.killFeed.innerHTML = '';
    this.updateScoreboard();
    this.startRound();
  }

  private startRound(): void {
    this.playerHp = this.playerMaxHp;
    this.hasLastKillShotDir = false;
    this.hasLastKillSourcePos = false;
    this.player.respawn(this.arena.playerSpawn);
    this.bot.reset(this.arena.botSpawn);
    this.weapons.resetForRound();
    this.weapons.setViewVisible(true);
    this.refs.scopeOverlay.classList.add('hidden');
    this.refs.crosshair.classList.remove('hidden');
    this.effects.clear();
    this.refs.damageLayer.innerHTML = '';

    this.phase = 'countdown';
    this.phaseTimer = 2.6;
    this.lastCountdownInt = -1;
    this.syncHudChatVisibility();
    this.syncPresenceActivity();
    this.updateHpHud();
    this.updateScoreboard();
    this.clearRespawnCurtain();
    this.showBanner('3', `RAUND ${this.roundNumber}`, '');
  }

  private readonly onBeforeUnload = (e: BeforeUnloadEvent): void => {
    const inActiveGame =
      this.phase !== 'menu' ||
      (this.gameMode === 'online' && Boolean(this.net.roomCode));
    if (!inActiveGame) return;
    e.preventDefault();
    e.returnValue = '';
  };

  private readonly onGlobalKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    const typingInInput = Boolean(
      target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
    );

    // Close in-game HUD chat cleanly on Escape without triggering game actions
    if (this.hudChatOpen && e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.closeHudChat();
      return;
    }

    // Quick-reply hotkeys [Y] ("Ha, kutib turing") / [N] ("Yo'q, hozir emas") while in-game
    if (
      !typingInInput &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      this.activeToastInvite &&
      this.phase !== 'menu'
    ) {
      if (e.code === 'KeyY') {
        e.preventDefault();
        this.replyWaitToInvite(this.activeToastInvite);
        return;
      }
      if (e.code === 'KeyN') {
        e.preventDefault();
        this.declineLobbyInvite(this.activeToastInvite);
        return;
      }
    }

    // Open in-game Online Match Chat on [T]
    if (
      !typingInInput &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      this.isLocked &&
      this.gameMode === 'online' &&
      this.onlineMatchActive &&
      this.phase !== 'menu' &&
      e.code === 'KeyT'
    ) {
      e.preventDefault();
      this.openHudChat();
      return;
    }

    // Block browser shortcuts (Ctrl+W, Ctrl+R, Ctrl+S, Ctrl+D, Ctrl+A, Ctrl+T, Ctrl+F, Ctrl+1..6)
    // while actively playing so crouching with Ctrl + WASD/R/1-6 never interrupts or closes the game.
    if (!typingInInput && this.isLocked && this.phase !== 'menu' && (e.ctrlKey || e.metaKey)) {
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'KeyC' ||
        e.code === 'KeyR' ||
        e.code === 'KeyT' ||
        e.code === 'KeyF' ||
        e.code === 'KeyN' ||
        e.code.startsWith('Digit') ||
        e.code === 'Space' ||
        e.code === 'Tab'
      ) {
        e.preventDefault();
      }
    }

    if (e.code !== 'Tab') return;
    if (this.gameMode !== 'online' || !this.onlineMatchActive || this.phase === 'menu') return;
    e.preventDefault();
    if (!this.tabBoardHeld) {
      this.tabBoardHeld = true;
      this.syncTabScoreboardVisibility();
    }
  };

  private readonly onGlobalKeyUp = (e: KeyboardEvent): void => {
    if (e.code !== 'Tab') return;
    if (this.tabBoardHeld) {
      e.preventDefault();
      this.tabBoardHeld = false;
      this.syncTabScoreboardVisibility();
    }
  };

  private readonly onWindowBlur = (): void => {
    if (this.tabBoardHeld || this.tabBoardToggled) {
      this.tabBoardHeld = false;
      this.tabBoardToggled = false;
      this.syncTabScoreboardVisibility();
    }
  };

  private readonly onSpectateMouseDown = (e: MouseEvent): void => {
    if (!this.isLocked) return;
    if (this.gameMode !== 'online' || !this.onlineMatchActive || !this.onlineSpectating) return;
    if (this.phase !== 'playing' && this.phase !== 'round_end') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, .scoreboard, .tab-scoreboard')) return;
    if (e.button === 0) {
      this.cycleSpectateTarget(1);
    } else if (e.button === 2) {
      this.cycleSpectateTarget(-1);
    }
  };

  private syncTabScoreboardVisibility(): void {
    const canShow = this.gameMode === 'online' && this.onlineMatchActive && this.phase !== 'menu';
    const open = canShow && (this.tabBoardHeld || this.tabBoardToggled);
    this.refs.tabScoreboard.classList.toggle('hidden', !open);
    this.refs.tabScoreboard.classList.toggle('interactive', open && this.tabBoardToggled);
    if (open) {
      this.renderTabScoreboard();
    }
  }

  private getHpColors(ratio: number): { bar: string; text: string; glow: string; border: string } {
    const r = Math.max(0, Math.min(1, ratio));
    // Smooth perceptual gradient: 100% emerald green (138°) -> 50% yellow (58°) -> 0% vivid red (0°)
    const hue = Math.round(r * 138);
    const hueStart = Math.max(0, hue - 12);
    const sat = 88;
    const light = 48 + (1 - Math.abs(r - 0.5) * 2) * 6;
    return {
      bar: `linear-gradient(90deg, hsl(${hueStart}, ${sat}%, ${Math.round(light - 6)}%), hsl(${hue}, ${sat}%, ${Math.round(light)}%))`,
      text: `hsl(${hue}, 92%, 58%)`,
      glow: `hsla(${hue}, 92%, 52%, 0.48)`,
      border: `hsla(${hue}, 88%, 54%, 0.45)`,
    };
  }

  private renderTabScoreboard(): void {
    const myT = this.myTeam;
    const enemyT: 0 | 1 = myT === 0 ? 1 : 0;
    this.refs.tabSbMap.textContent = MAP_NAMES[this.currentMapId];
    this.refs.tabSbRound.textContent = `RAUND ${this.roundNumber} • ${this.onlineTargetRounds} GACHA`;
    this.refs.tabSbBlueScore.textContent = String(this.teamScores[myT]);
    this.refs.tabSbRedScore.textContent = String(this.teamScores[enemyT]);
    this.refs.tabSbHint.textContent = this.tabBoardToggled
      ? 'Yopish uchun ekranga teging'
      : "TAB tugmasini qo'yib yuborish — yopish";

    const renderTeam = (team: 0 | 1, container: HTMLElement) => {
      const list = this.roomPlayers
        .filter((p) => p.team === team)
        .sort((a, b) => b.score - a.score || (a.deaths ?? 0) - (b.deaths ?? 0));
      container.innerHTML = '';
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'tab-sb-empty';
        empty.textContent = "O'yinchilar yo'q";
        container.appendChild(empty);
        return;
      }
      for (const p of list) {
        const isMe = p.slot === this.net.slot;
        const isHost = p.slot === this.net.hostSlot;
        const row = document.createElement('div');
        row.className = `tab-sb-row${isMe ? ' me' : ''}${p.alive ? '' : ' dead'}`;
        const label = `${isHost ? '★ ' : ''}${p.name}${isMe ? ' (SIZ)' : ''}`;
        const hpNum = Math.max(0, Math.round(p.hp));
        const hpStyle = p.alive ? ` style="color:${this.getHpColors(hpNum / 100).text}"` : '';
        const statusTxt = p.alive ? `${hpNum} HP` : "O'LGAN";
        const pillHtml = p.isBot
          ? '<span class="mp-slot-bot-tag">BOT</span>'
          : `<span class="mp-lvl-pill">LVL ${p.level ?? 1}</span>`;
        const safeLabel = this.escapeHtml(label);
        row.innerHTML =
          `<span class="tsb-name" title="${safeLabel}"><span class="tsb-dot"></span><span class="tsb-label">${safeLabel}</span>${pillHtml}</span>` +
          `<span class="tsb-num tsb-kill">${p.score}</span>` +
          `<span class="tsb-num tsb-death">${p.deaths ?? 0}</span>` +
          `<span class="tsb-st"${hpStyle}>${statusTxt}</span>`;
        container.appendChild(row);
      }
    };

    // Always display YOUR team in the left blue column and ENEMY team in the right red column!
    renderTeam(myT, this.refs.tabSbBlueRows);
    renderTeam(enemyT, this.refs.tabSbRedRows);
  }

  private getAliveTeammates(): RemotePlayer[] {
    return Array.from(this.remotePlayers.values())
      .filter((rp) => rp.isTeammate && rp.alive)
      .sort((a, b) => a.slot - b.slot);
  }

  private cycleSpectateTarget(dir: 1 | -1): void {
    const mates = this.getAliveTeammates();
    if (mates.length === 0) {
      this.spectateSlot = null;
      return;
    }
    this.spectateDelayTimer = 0;
    const curIdx = mates.findIndex((m) => m.slot === this.spectateSlot);
    const nextIdx =
      curIdx === -1
        ? 0
        : (curIdx + dir + mates.length) % mates.length;
    this.spectateSlot = mates[nextIdx].slot;
    this.spectateSnapCam = true;
    this.audio.playSwitch();
  }

  private stopSpectating(): void {
    this.spectateSlot = null;
    this.spectateDelayTimer = 0;
    this.spectateSnapCam = true;
    this.lastSpectateName = '';
    this.lastSpectateHp = -1;
    this.refs.spectateUi.classList.add('hidden');
    document.body.classList.remove('spectating-active');
  }

  private updateSpectatorCamera(dt: number): RemotePlayer | null {
    const mates = this.getAliveTeammates();
    if (mates.length === 0) {
      this.refs.spectateUi.classList.add('hidden');
      document.body.classList.remove('spectating-active');
      return null;
    }

    let target = mates.find((m) => m.slot === this.spectateSlot) ?? null;
    if (!target) {
      target = mates[0];
      this.spectateSlot = target.slot;
      this.spectateSnapCam = true;
    }

    document.body.classList.add('spectating-active');
    this.refs.spectateUi.classList.remove('hidden');

    if (this.lastSpectateName !== target.displayName) {
      this.lastSpectateName = target.displayName;
      this.refs.spectateName.textContent = target.displayName;
    }
    const hpInt = Math.max(0, Math.round(target.hp));
    if (this.lastSpectateHp !== hpInt) {
      this.lastSpectateHp = hpInt;
      const ratio = hpInt / target.maxHp;
      const cols = this.getHpColors(ratio);
      this.refs.spectateHpVal.textContent = `${hpInt} HP`;
      this.refs.spectateHpVal.style.color = cols.text;
      this.refs.spectateHpFill.style.width = `${Math.round(ratio * 100)}%`;
      this.refs.spectateHpFill.style.background = cols.bar;
      this.refs.spectateHpFill.style.boxShadow = `0 0 10px ${cols.glow}`;
    }
    this.refs.spectateHint.textContent =
      mates.length > 1 ? 'LMB: Keyingi jamoadosh' : 'Yagona tirik jamoadosh';
    this.refs.spectatePrevBtn.classList.toggle('dim', mates.length < 2);
    this.refs.spectateNextBtn.classList.toggle('dim', mates.length < 2);

    // Smooth wall-safe over-the-shoulder camera following teammate's position & aim
    const yaw = target.camYaw;
    const pitch = target.camPitch;
    const cosP = Math.cos(pitch);
    const fwdX = -Math.sin(yaw) * cosP;
    const fwdY = Math.sin(pitch);
    const fwdZ = -Math.cos(yaw) * cosP;
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    const pivot = target.getHeadCenter();
    const desiredCam = new THREE.Vector3(
      pivot.x - fwdX * 3.4 + rightX * 0.65,
      pivot.y - fwdY * 1.4 + 0.32,
      pivot.z - fwdZ * 3.4 + rightZ * 0.65
    );
    const camDir = new THREE.Vector3().subVectors(desiredCam, pivot);
    const camDist = camDir.length();
    if (camDist > 0.05) {
      camDir.divideScalar(camDist);
      const wallHit = raycastWorld(pivot, camDir, camDist, this.arena.colliders, this.arena.ramps);
      if (wallHit) {
        desiredCam.copy(pivot).addScaledVector(camDir, Math.max(0.45, wallHit.distance - 0.3));
      }
    }
    desiredCam.y = Math.max(target.position.y + 0.55, desiredCam.y);

    const desiredLook = new THREE.Vector3(
      pivot.x + fwdX * 18,
      pivot.y + fwdY * 18,
      pivot.z + fwdZ * 18
    );

    if (this.spectateSnapCam) {
      this.spectateCamPos.copy(desiredCam);
      this.spectateLookPos.copy(desiredLook);
      this.spectateSnapCam = false;
    } else {
      const blend = 1 - Math.exp(-14 * dt);
      this.spectateCamPos.lerp(desiredCam, blend);
      this.spectateLookPos.lerp(desiredLook, blend);
    }

    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, this.player.baseFov, 1 - Math.exp(-10 * dt));
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.spectateCamPos);
    this.camera.lookAt(this.spectateLookPos);
    return target;
  }

  private clearRespawnCurtain(): void {
    this.respawnHideTimer = 0;
    this.refs.roundFade.classList.remove('instant');
  }

  private handleBotDamaged(evt: DamageEvent): void {
    this.totalDamage += evt.amount;
    if (evt.headshot) this.totalHeadshots += 1;

    // Hitmarker flash
    this.hitmarkerTimer = 0.16;
    this.refs.hitmarker.classList.add('show');
    this.refs.hitmarker.classList.toggle('headshot', evt.headshot);

    // Floating damage number projected onto screen
    this.spawnDamageNumber(evt.worldPos, evt.amount, evt.headshot);

    if (this.gameMode === 'training') {
      if (evt.killed) {
        this.trainingKills += 1;
        this.audio.playRoundEnd(true);
        this.pushKillFeedNames('SIZ', 'NISHON', true, evt.weaponName, evt.headshot);
      }
      this.updateScoreboard();
      return;
    }

    if (this.gameMode === 'online' && this.onlineMatchActive) {
      this.net.send({
        type: 'hit',
        targetSlot: evt.targetSlot,
        damage: evt.amount,
        headshot: evt.headshot,
        weapon: evt.weaponName,
        fromPos: [this.player.position.x, this.player.position.y, this.player.position.z],
      });
      return;
    }

    if (evt.killed && this.phase === 'playing') {
      this.lastKillWeapon = evt.weaponName;
      this.lastKillHeadshot = evt.headshot;
      this.endRound(true);
    }
  }

  private computeStereoPan(worldPos: THREE.Vector3): number {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const toSound = new THREE.Vector3().subVectors(worldPos, this.camera.position);
    const len = toSound.length();
    if (len < 0.05) return 0;
    return THREE.MathUtils.clamp(toSound.dot(right) / len, -1, 1);
  }

  private triggerBulletFlybyAudio(
    from: THREE.Vector3,
    to: THREE.Vector3,
    bulletSpeed: number,
    isSniper: boolean
  ): void {
    const seg = new THREE.Vector3().subVectors(to, from);
    const segLen = seg.length();
    if (segLen < 1.5) return;
    const dir = seg.clone().divideScalar(segLen);
    const head = this.camera.position;
    const toHead = new THREE.Vector3().subVectors(head, from);
    const proj = toHead.dot(dir);
    // Only play flyby when the bullet actually travels past the player's position
    if (proj <= 0.8 || proj >= segLen + 0.5) return;

    const closest = from.clone().addScaledVector(dir, Math.min(segLen, proj));
    const closestDist = closest.distanceTo(head);
    if (closestDist > 5.2) return;

    const pan = this.computeStereoPan(closest);
    const delaySec = Math.max(0, proj / Math.max(60, bulletSpeed));
    this.audio.playBulletFlyby(closestDist, pan, { delaySec, isSniper });
  }

  private showDamageDirection(sourcePos: THREE.Vector3): void {
    const dx = sourcePos.x - this.player.position.x;
    const dz = sourcePos.z - this.player.position.z;
    const cosY = Math.cos(this.player.yaw);
    const sinY = Math.sin(this.player.yaw);
    const rx = dx * cosY - dz * sinY;
    const ry = dx * sinY + dz * cosY;
    this.damageDirAngleDeg = (Math.atan2(rx, -ry) * 180) / Math.PI;
    this.damageDirTimer = 0.65;
    this.refs.damageDir.style.transform = `translate(-50%, -50%) rotate(${this.damageDirAngleDeg.toFixed(1)}deg)`;
    this.refs.damageDir.style.opacity = '1';
  }

  private damagePlayer(
    amount: number,
    headshot = false,
    sourcePos?: THREE.Vector3,
    shotDir?: THREE.Vector3
  ): void {
    if (this.phase !== 'playing' || amount <= 0) return;

    if (this.gameMode === 'training') {
      // Never die in Training mode; clamp HP at 1 and auto-heal shortly after
      this.playerHp = Math.max(1, this.playerHp - amount);
      this.trainingHealTimer = 1.6;
      this.damageFlashTimer = 0.24;
      this.player.addCameraShake(0.2);
      this.audio.playPlayerHurt();
      this.updateHpHud();
      return;
    }

    this.playerHp = Math.max(0, this.playerHp - amount);
    this.damageFlashTimer = headshot ? 0.42 : 0.3;
    this.player.addCameraShake(headshot ? 0.42 : 0.24);
    this.audio.playPlayerHurt();
    this.updateHpHud();

    if (sourcePos) {
      this.lastKillSourcePos.copy(sourcePos);
      this.hasLastKillSourcePos = true;
      this.showDamageDirection(sourcePos);
    }
    if (shotDir) {
      this.lastKillShotDir.copy(shotDir);
      this.hasLastKillShotDir = true;
    } else if (sourcePos) {
      this.lastKillShotDir.subVectors(this.player.position, sourcePos).normalize();
      this.hasLastKillShotDir = true;
    }

    if (this.playerHp <= 0) {
      this.lastKillWeapon = sourcePos ? 'RIFLE' : 'GRENADE';
      this.lastKillHeadshot = headshot;
      this.endRound(false);
    }
  }

  private resolveWeaponIconId(weaponName: string): WeaponId {
    const upper = weaponName.toUpperCase();
    if (upper.includes('SHOTGUN')) return 'shotgun';
    if (upper.includes('SNIPER')) return 'sniper';
    if (upper.includes('PISTOL')) return 'pistol';
    if (upper.includes('KATANA')) return 'katana';
    if (upper.includes('GRENADE')) return 'grenade';
    return 'rifle';
  }

  private pushKillFeed(playerWon: boolean, weaponName: string, headshot: boolean): void {
    const opp = this.gameMode === 'online' ? this.opponentName : 'BOT';
    if (playerWon) {
      this.pushKillFeedNames('SIZ', opp, true, weaponName, headshot);
    } else {
      this.pushKillFeedNames(opp, 'SIZ', false, weaponName, headshot);
    }
  }

  private pushKillFeedNames(
    killerName: string,
    victimName: string,
    localWon: boolean,
    weaponName: string,
    headshot: boolean
  ): void {
    const item = document.createElement('div');
    item.className = `${localWon ? 'kf-item' : 'kf-item bot-kill'}${headshot ? ' is-hs' : ''}`;
    const wid = this.resolveWeaponIconId(weaponName);
    const svgIcon = this.getWeaponSilhouetteSvg(wid);
    const hsTag = headshot
      ? '<span class="kf-hs"><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="8" r="5"/><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none"/><path d="M8 1v2.5M8 12.5V15M1 8h2.5M12.5 8H15"/></svg>HEADSHOT</span>'
      : '';
    const kSafe = this.escapeHtml(killerName);
    const vSafe = this.escapeHtml(victimName);
    const wSafe = this.escapeHtml(weaponName);
    const weaponBadge = `<span class="kf-weapon-wrap">${svgIcon}<span class="kf-weapon">${wSafe}</span></span>`;
    item.innerHTML = `<span class="${localWon ? 'kf-you' : 'kf-bot'}">${kSafe}</span>${weaponBadge}${hsTag}<span class="${localWon ? 'kf-bot' : 'kf-you'}">${vSafe}</span>`;
    this.refs.killFeed.prepend(item);
    const maxItems = this.useTouch() ? 3 : 4;
    while (this.refs.killFeed.children.length > maxItems) {
      this.refs.killFeed.lastChild?.remove();
    }
    setTimeout(() => item.remove(), 4800);
  }

  private endRound(playerWon: boolean): void {
    if (playerWon) this.playerScore += 1;
    else this.botScore += 1;

    this.pushKillFeed(playerWon, this.lastKillWeapon, this.lastKillHeadshot);
    this.audio.playRoundEnd(playerWon);
    this.updateScoreboard();
    this.weapons.clearInput();
    this.refs.scopeOverlay.classList.add('hidden');

    if (!playerWon) {
      this.weapons.setViewVisible(false);
      this.player.startDeathFall(
        this.hasLastKillSourcePos ? this.lastKillSourcePos : this.bot.position,
        this.hasLastKillShotDir ? this.lastKillShotDir : undefined,
        this.lastKillHeadshot
      );
      this.refs.crosshair.classList.add('hidden');
      this.refs.scopeOverlay.classList.add('hidden');
    }

    const detail = this.lastKillHeadshot
      ? `${this.lastKillWeapon} • HEADSHOT`
      : this.lastKillWeapon;
    const scoreLine = `${this.playerScore} - ${this.botScore}`;

    // VS Bot mode runs endlessly until the player chooses to return to Lobby!
    this.phase = 'round_end';
    this.phaseTimer = playerWon ? 2.2 : 2.9;
    this.showBanner(
      playerWon ? 'RAUND SIZNIKI!' : 'BOT YUTDI',
      `${detail} • ${scoreLine}`,
      playerWon ? 'win' : 'lose'
    );
    if (this.gameMode === 'bot') {
      void this.awardBotRoundReward(playerWon, this.lastKillHeadshot, detail, scoreLine);
    }
  }

  private showBanner(main: string, sub: string, tone: '' | 'win' | 'lose'): void {
    this.refs.centerBanner.classList.remove('hidden');
    this.refs.bannerMain.textContent = main;
    this.refs.bannerMain.className = `banner-main ${tone}`;
    this.refs.bannerSub.textContent = sub;
  }

  private hideBanner(): void {
    this.refs.centerBanner.classList.add('hidden');
  }

  private spawnDamageNumber(worldPos: THREE.Vector3, amount: number, headshot: boolean): void {
    this.projVec.copy(worldPos);
    this.projVec.y += 0.25;
    this.projVec.project(this.camera);
    if (this.projVec.z > 1) return;

    const x = (this.projVec.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 24;
    const y = (-this.projVec.y * 0.5 + 0.5) * window.innerHeight;

    const el = document.createElement('div');
    el.className = headshot ? 'dmg-num headshot' : 'dmg-num';
    el.textContent = headshot ? `-${amount}!` : `-${amount}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.refs.damageLayer.appendChild(el);
    setTimeout(() => el.remove(), 680);
  }

  private updateScoreboard(): void {
    if (this.gameMode === 'training') {
      this.refs.sbLeftName.textContent = 'NISHON';
      this.refs.sbRightName.textContent = 'HS';
      this.refs.sbTarget.textContent = 'BOTSIZ';
      this.refs.playerScore.textContent = String(this.trainingKills);
      this.refs.botScore.textContent = String(this.totalHeadshots);
      this.refs.roundLabel.textContent = 'TRAINING';
      return;
    }
    if (this.gameMode === 'online' && this.net.roomCode) {
      const myT = this.myTeam;
      const enemyT: 0 | 1 = myT === 0 ? 1 : 0;
      this.refs.sbLeftName.textContent = 'SIZNING';
      this.refs.sbRightName.textContent = 'RAQIB';
      this.refs.sbTarget.textContent = `${this.onlineTargetRounds} GACHA`;
      this.refs.playerScore.textContent = String(this.teamScores[myT]);
      this.refs.botScore.textContent = String(this.teamScores[enemyT]);
    } else {
      this.refs.sbLeftName.textContent = 'SIZ';
      this.refs.sbRightName.textContent = 'BOT';
      this.refs.sbTarget.textContent = 'CHEKSIZ';
      this.refs.playerScore.textContent = String(this.playerScore);
      this.refs.botScore.textContent = String(this.botScore);
    }
    this.refs.roundLabel.textContent = `RAUND ${this.roundNumber}`;
  }

  private updateHpHud(): void {
    const ratio = Math.max(0, Math.min(1, this.playerHp / this.playerMaxHp));
    const pct = ratio * 100;
    const cols = this.getHpColors(ratio);
    this.refs.hpValue.textContent = String(this.playerHp);
    this.refs.hpValue.style.color = cols.text;
    this.refs.hpValue.style.textShadow = `0 0 10px ${cols.glow}`;
    this.refs.hpFill.style.width = `${pct}%`;
    this.refs.hpFill.style.background = cols.bar;
    this.refs.hpFill.style.boxShadow = `0 0 12px ${cols.glow}`;
    const low = this.playerHp <= 30;
    this.refs.hpValue.classList.toggle('low', low);
    this.refs.hpFill.classList.toggle('low', low);
  }

  private getViewportSize(): { w: number; h: number } {
    const vv = window.visualViewport;
    const w = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
    const h = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
    return { w, h };
  }

  private readonly onResize = (): void => {
    const { w, h } = this.getViewportSize();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(w, h);

    // On iPhone Safari, automatically dismiss the rotate screen the moment user tilts to landscape!
    if (this.isIOS && !this.isFullscreenSupported() && this.useTouch()) {
      if (w > h) {
        this.iosPortraitDismissed = false;
        this.hideRelockPrompt();
        window.scrollTo(0, 0);
      } else if (!this.iosPortraitDismissed && !this.touch.isEditing()) {
        this.showRelockPrompt('ios');
      }
    }
  };

  private readonly onOrientationChange = (): void => {
    window.scrollTo(0, 0);
    this.onResize();
    setTimeout(this.onResize, 160);
    setTimeout(this.onResize, 420);
  };

  private isFullscreenActive(): boolean {
    const d = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement || d.webkitFullscreenElement);
  }

  private isFullscreenSupported(): boolean {
    if (this.isIOS) return false;
    const d = document as Document & { webkitFullscreenEnabled?: boolean };
    return Boolean(document.fullscreenEnabled || d.webkitFullscreenEnabled);
  }

  private showRelockPrompt(mode: 'launch' | 'resume' | 'ios' = 'resume'): void {
    if (!this.useTouch() || this.touch.isEditing()) return;
    if (mode === 'resume' && !this.isLocked) return;
    if (mode !== 'ios' && !this.isFullscreenSupported()) return;
    this.needsOrientationRelock = true;
    this.player.clearInputs();
    this.weapons.clearInput();
    const titleEl = this.refs.resumeLandscape.querySelector('.rl-title');
    const pillEl = this.refs.resumeLandscape.querySelector('.rl-pill');
    const subEl = this.refs.resumeLandscape.querySelector('.rl-sub');
    const iosTipEl = this.refs.resumeLandscape.querySelector('#rl-ios-tip');
    const skipEl = this.refs.resumeLandscape.querySelector('#rl-skip');
    if (titleEl) {
      titleEl.textContent = mode === 'resume' ? "O'YINGA QAYTISH" : 'RIVALS 3D';
    }
    if (pillEl) {
      pillEl.textContent =
        mode === 'ios' ? 'TELEFONNI GORIZONTAL AYLANTIRING' : 'FULLSCREEN • LANDSCAPE';
    }
    if (subEl) {
      subEl.textContent =
        mode === 'ios'
          ? 'iPhone Safari avtomatik burilishga ruxsat bermaydi — telefonni yonbosh qiling.'
          : mode === 'launch'
            ? "To'liq ekran va gorizontal rejim uchun ekranga teging"
            : "Ekranga teging — gorizontal to'liq ekran tiklanadi";
    }
    iosTipEl?.classList.toggle('hidden', !(mode === 'ios' && !this.isStandalone));
    skipEl?.classList.toggle('hidden', mode !== 'ios');
    this.refs.resumeLandscape.classList.remove('hidden');
  }

  private hideRelockPrompt(): void {
    this.needsOrientationRelock = false;
    this.refs.resumeLandscape.classList.add('hidden');
  }

  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.player.clearInputs();
      this.weapons.clearInput();
      return;
    }
    if (this.useTouch()) {
      this.tryLockLandscapeOnly();
      if (!this.isFullscreenActive()) {
        this.showRelockPrompt(this.isLocked ? 'resume' : 'launch');
      }
    }
  };

  private readonly onFullscreenChange = (): void => {
    if (this.isFullscreenActive()) {
      this.hideRelockPrompt();
      if (this.useTouch()) {
        this.tryLockLandscapeOnly();
      } else if (this.isLocked && this.phase !== 'menu') {
        this.lockGameKeyboard();
      }
      setTimeout(this.onResize, 120);
      setTimeout(this.onResize, 350);
    } else {
      if (!this.useTouch()) {
        this.unlockGameKeyboard();
      } else if (this.isLocked) {
        this.showRelockPrompt('resume');
      } else if (window.innerHeight > window.innerWidth) {
        this.needsOrientationRelock = true;
      }
    }
  };

  private readonly onPointerLockChange = (): void => {
    if (this.useTouch()) return;
    this.isLocked = document.pointerLockElement === this.renderer.domElement;
    if (this.isLocked) {
      if (this.isFullscreenActive()) this.lockGameKeyboard();
      this.lobbyStage.group.visible = false;
      document.body.classList.remove('pubg-lobby', 'lobby-drawer-open');
      this.refs.overlay.classList.add('hidden');
      this.refs.hud.classList.remove('hidden');
      this.refs.worldUi.classList.remove('hidden');
    } else {
      this.handleSessionPaused();
    }
  };

  private handleSessionPaused(): void {
    this.unlockGameKeyboard();
    this.hideRelockPrompt();
    this.closeHudChat();
    this.tabBoardHeld = false;
    this.tabBoardToggled = false;
    this.syncTabScoreboardVisibility();
    this.refs.spectateUi.classList.add('hidden');
    document.body.classList.remove('spectating-active');
    this.clearRespawnCurtain();
    this.player.clearInputs();
    this.weapons.clearInput();
    this.player.resetCameraFov();
    this.touch.setVisible(false);
    document.body.classList.remove('touch-active');
    this.refs.pauseBtn.classList.add('hidden');
    this.refs.scopeOverlay.classList.add('hidden');
    this.refs.hud.classList.add('hidden');
    this.refs.worldUi.classList.add('hidden');
    this.refs.overlay.classList.remove('hidden');

    if (this.phase === 'match_end') {
      this.switchMenuTab('play');
      this.openMatchEndOverlay();
    } else if (this.phase !== 'menu') {
      this.switchMenuTab('play');
      this.refs.overlayTag.textContent = this.gameMode === 'training' ? 'TRAINING PAUZA' : 'PAUZA';
      this.refs.overlayTitle.innerHTML = 'RIVALS<span>3D</span>';
      this.refs.overlaySubtitle.textContent =
        this.gameMode === 'training'
          ? "Training to'xtatilgan. Xarita, qurol yoki nishonlarni o'zgartirib davom eting."
          : this.canManageCurrentRoom()
            ? "O'yin to'xtatilgan. Pastdan ikki jamoaga +1 BOT qo'shish / −1 BOT chiqarish yoki davom etish mumkin."
            : "O'yin to'xtatilgan. Sozlamalarni o'zgartiring yoki davom eting.";
      this.refs.statsRow.classList.add('hidden');
      this.refs.matchRewardCard.classList.add('hidden');
      this.refs.diffGroup.classList.toggle('hidden', this.gameMode !== 'bot');
      this.refs.trainingCard.classList.toggle('hidden', this.gameMode !== 'training');
      if (this.gameMode === 'online' && this.net.roomCode) {
        this.refs.onlineBox.classList.remove('hidden');
        this.refs.onlineBox.classList.add('in-room');
        this.refs.mpRoomPill.classList.remove('hidden');
        this.updateBotControlsUI();
      }
      this.refs.playBtn.classList.remove('hidden');
      this.refs.playBtn.textContent = 'DAVOM ETISH';
      this.refs.restartBtn.classList.toggle('hidden', this.gameMode === 'online');
      this.refs.restartBtn.textContent =
        this.gameMode === 'training' ? 'QAYTA BOSHLASH' : "QAYTA O'YNASH";
      this.refs.lobbyBtn.classList.remove('hidden');
    }
  }

  private openMatchEndOverlay(): void {
    const isOnline = this.gameMode === 'online' && Boolean(this.net.roomCode);
    const won = isOnline
      ? this.teamScores[this.myTeam] >= this.onlineTargetRounds
      : this.playerScore >= this.botScore;
    this.refs.overlayTag.textContent = won ? "MATCH G'OLIBI" : 'MATCH TUGADI';
    this.refs.overlayTitle.innerHTML = won ? "G'ALABA<span>!</span>" : "YUTQAZ<span>DINGIZ</span>";
    this.refs.overlaySubtitle.textContent = won
      ? 'Ajoyib o‘yin! Qayta o‘ynash yoki qiyinchilikni oshirish mumkin.'
      : "Yana urinib ko'ring — headshot va slide'dan foydalaning!";
    this.refs.statsRow.classList.remove('hidden');
    this.renderMatchRewardCard();
    this.refs.statScore.textContent = isOnline
      ? `${this.teamScores[0]} - ${this.teamScores[1]}`
      : `${this.playerScore} - ${this.botScore}`;
    this.updateMapSelectorVisibility();
    this.refs.statHeadshots.textContent = String(this.totalHeadshots);
    const acc =
      this.weapons.shotsFired > 0
        ? Math.round((this.weapons.shotsHit / this.weapons.shotsFired) * 100)
        : 0;
    this.refs.statAccuracy.textContent = `${acc}%`;
    this.refs.statDamage.textContent = String(this.totalDamage);
    this.refs.playBtn.textContent = "QAYTA O'YNASH";
    this.refs.restartBtn.classList.add('hidden');
    this.refs.lobbyBtn.classList.remove('hidden');
  }

  private readonly loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    const frameStartMs = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    this.arena.update(dt, this.elapsed);
    this.effects.update(dt, this.camera);
    this.ambientMotes.rotation.y = this.elapsed * 0.015;
    this.ambientMotes.position.y = Math.sin(this.elapsed * 0.45) * 0.35;

    // Hitmarker, directional arrow & damage vignette decay
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.refs.hitmarker.classList.remove('show');
    }
    if (this.botAlertTimer > 0) {
      this.botAlertTimer = Math.max(0, this.botAlertTimer - dt);
    }
    let dirOpacity = '0';
    if (this.damageDirTimer > 0) {
      this.damageDirTimer = Math.max(0, this.damageDirTimer - dt);
      dirOpacity = String(Math.min(1, this.damageDirTimer / 0.35));
    }
    if (this.lastDamageDirOpacity !== dirOpacity) {
      this.lastDamageDirOpacity = dirOpacity;
      this.refs.damageDir.style.opacity = dirOpacity;
    }
    let vigOpacity = '0';
    const activeSpectateCam =
      this.gameMode === 'online' &&
      this.onlineMatchActive &&
      this.onlineSpectating &&
      this.spectateDelayTimer <= 0 &&
      (this.phase === 'playing' || this.phase === 'round_end') &&
      this.spectateSlot !== null;
    if (this.player.dead && this.phase !== 'menu' && !activeSpectateCam) {
      vigOpacity = '0.72';
    } else if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      vigOpacity = String(Math.min(1, this.damageFlashTimer / 0.3));
    }
    if (this.lastVignetteOpacity !== vigOpacity) {
      this.lastVignetteOpacity = vigOpacity;
      this.refs.damageVignette.style.opacity = vigOpacity;
    }

    // Auto-dismiss floating invite toast (paused while keyboard focus is inside; invite stays in Requests tab)
    if (this.inviteToastTimer > 0 && !this.refs.inviteToast.matches(':focus-within')) {
      this.inviteToastTimer -= dt;
      if (this.inviteToastTimer <= 0) {
        this.hideInviteToast();
      }
    }
    if (this.replyToastTimer > 0 && !this.refs.replyToast.matches(':focus-within')) {
      this.replyToastTimer -= dt;
      if (this.replyToastTimer <= 0) {
        this.hideReplyToast();
      }
    }
    // Live 1s countdown refresh in-place (never rebuilds DOM while hovering/clicking buttons!)
    if (this.refs.friendsDialog.open && this.inviteCooldownUntil.size > 0) {
      this.inviteCooldownUiTick += dt;
      if (this.inviteCooldownUiTick >= 1.0) {
        this.inviteCooldownUiTick = 0;
        if (this.activeDmFriend) this.updateActiveDmHeader();
        else if (this.activeFriendsTab === 'list') this.updateFriendInviteCooldownButtons();
      }
    }

    // Complete round respawn curtain smoothly once all actors are settled at spawn
    if (this.respawnHideTimer > 0) {
      this.respawnHideTimer -= dt;
      if (this.respawnHideTimer <= 0) {
        this.respawnHideTimer = 0;
        if (this.gameMode === 'online') {
          for (const rp of this.remotePlayers.values()) rp.group.visible = true;
          this.weapons.setViewVisible(!this.onlineSpectating && this.phase !== 'menu');
        } else if (this.gameMode === 'bot') {
          this.bot.group.visible = true;
          this.weapons.setViewVisible(this.phase !== 'menu');
        }
        this.refs.roundFade.classList.remove('instant');
      }
    }

    if (this.phase === 'menu') {
      // PUBG Mobile-style 3D showcase: hero operator + squad lineup standing on glowing pedestal
      this.lobbyStage.updateCameraAndAnim(this.camera, this.elapsed, this.player.baseFov);
      if (this.gameMode === 'bot') {
        this.bot.update(dt, this.player.position, this.player.getEyeY(), this.player.velocity, false);
      }
    } else if (this.isLocked) {
      this.lobbyStage.group.visible = false;
      const isOnline = this.gameMode === 'online' && this.onlineMatchActive;

      // Phase timers (server drives round_start/fight/round_end in online mode!)
      if (this.phase === 'countdown') {
        this.phaseTimer -= dt;
        const count = Math.ceil(this.phaseTimer);
        if (count > 0 && count !== this.lastCountdownInt) {
          this.lastCountdownInt = count;
          this.audio.playCountdown(false);
          this.showBanner(String(count), `RAUND ${this.roundNumber}`, '');
        }
        if (this.gameMode === 'bot' && this.phaseTimer <= 0) {
          this.phase = 'playing';
          this.audio.playCountdown(true);
          this.showBanner('FIGHT!', '', 'win');
          setTimeout(() => {
            if (this.phase === 'playing') this.hideBanner();
          }, 550);
        }
      } else if (this.phase === 'round_end' && this.gameMode === 'bot') {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this.roundNumber += 1;
          this.startRound();
        }
      } else if (this.phase === 'match_end') {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this.exitPlaySession();
        }
      }

      const combatActive =
        this.phase === 'playing' && !(isOnline && this.onlineSpectating) && !this.hudChatOpen;
      const playerCanMove =
        !this.hudChatOpen &&
        ((this.phase === 'playing' && !(isOnline && this.onlineSpectating)) ||
          (this.phase === 'round_end' && !this.player.dead && !(isOnline && this.onlineSpectating)));

      if (this.useTouch()) {
        this.player.setTouchMove(this.touch.moveX, this.touch.moveY, this.touch.sprint);
      }

      const willSpectate =
        isOnline &&
        this.onlineSpectating &&
        this.spectateDelayTimer <= 0 &&
        (this.phase === 'playing' || this.phase === 'round_end') &&
        this.getAliveTeammates().length > 0;

      this.gyro.update(dt);
      const hudState = willSpectate
        ? { moveState: 'idle' as MoveState, speed: 0, grounded: true, sliding: false }
        : this.player.update(dt, playerCanMove);
      const weaponHud = this.weapons.update(dt, combatActive, hudState.speed);

      let spectatedMate: RemotePlayer | null = null;
      if (isOnline) {
        if (this.net.hostSlot === this.net.slot && this.phase === 'playing') {
          this.updateOnlineBots(dt);
        }
        for (const [slot, rp] of this.remotePlayers.entries()) {
          rp.update(dt);
          const at = this.remoteAlertTimers.get(slot) ?? 0;
          if (at > 0) this.remoteAlertTimers.set(slot, Math.max(0, at - dt));
        }

        // Teammate Spectator Camera when dead in Online 3v3
        if (this.onlineSpectating && (this.phase === 'playing' || this.phase === 'round_end')) {
          if (this.spectateDelayTimer > 0) {
            this.spectateDelayTimer -= dt;
          } else {
            spectatedMate = this.updateSpectatorCamera(dt);
          }
        } else if (this.spectateSlot !== null || !this.refs.spectateUi.classList.contains('hidden')) {
          this.stopSpectating();
        }

        // Only send position updates while actively playing and alive (zero stale packets during countdown!)
        if (this.phase === 'playing' && !this.onlineSpectating) {
          this.netSendTimer += dt;
          if (this.netSendTimer >= 0.05) {
            this.netSendTimer = 0;
            this.net.send({
              type: 'state',
              round: this.roundNumber,
              x: Number(this.player.position.x.toFixed(3)),
              y: Number(this.player.position.y.toFixed(3)),
              z: Number(this.player.position.z.toFixed(3)),
              yaw: Number(this.player.yaw.toFixed(4)),
              pitch: Number(this.player.pitch.toFixed(3)),
              weapon: this.weapons.activeId,
              crouch: hudState.moveState === 'crouch' || hudState.moveState === 'slide',
              grounded: hudState.grounded,
            });
          }
        }
      } else if (this.gameMode === 'training') {
        if (this.trainingHealTimer > 0) {
          this.trainingHealTimer -= dt;
          if (this.trainingHealTimer <= 0 && this.playerHp < this.playerMaxHp) {
            this.playerHp = this.playerMaxHp;
            this.updateHpHud();
          }
        }
        this.trainingRange.update(dt, this.elapsed);
      } else if (this.gameMode === 'bot') {
        const botShot = this.bot.update(
          dt,
          this.player.position,
          this.player.getEyeY(),
          this.player.velocity,
          combatActive,
          this.weapons.getGrenadePositions()
        );
        if (botShot) {
          this.botAlertTimer = 0.55;
          const shooterDist = this.camera.position.distanceTo(botShot.from);
          const shooterPan = this.computeStereoPan(botShot.from);
          this.audio.playBotShot(shooterDist, shooterPan);
          if (!botShot.hitPlayer) {
            this.triggerBulletFlybyAudio(botShot.from, botShot.to, 190, false);
          }
          const shotDir = new THREE.Vector3().subVectors(botShot.to, botShot.from).normalize();
          const botWallHit = !botShot.hitPlayer ? botShot.worldHit : null;
          this.effects.spawnTracer(
            botShot.from,
            botShot.to,
            botShot.headshot ? 0xfde047 : 0xf87171,
            botShot.headshot ? 0.044 : 0.032,
            0.11,
            {
              weapon: 'bot',
              onArrive: botWallHit
                ? () => {
                    this.effects.spawnSurfaceImpact(
                      botWallHit.point,
                      botWallHit.normal,
                      botWallHit.material,
                      shotDir,
                      0.9
                    );
                    this.audio.playSurfaceImpact(
                      botWallHit.material,
                      this.camera.position.distanceTo(botWallHit.point)
                    );
                  }
                : undefined,
            }
          );
          if (botShot.hitPlayer) {
            this.damagePlayer(botShot.damage, botShot.headshot, this.bot.position, shotDir);
          }
        }
      }

      // Render minimap every animation frame at full display FPS (zero artificial 30 FPS cap)
      const grenades = this.weapons.getGrenadePositions();
      if (isOnline) {
        this.radarBlips.length = 0;
        for (const [slot, rp] of this.remotePlayers.entries()) {
          if (spectatedMate && slot === spectatedMate.slot) continue;
          this.radarBlips.push({
            pos: rp.position,
            alive: rp.alive,
            alertTimer: this.remoteAlertTimers.get(slot) ?? 0,
            teammate: rp.isTeammate,
          });
        }
        this.radar.render(
          {
            playerPos: spectatedMate ? spectatedMate.position : this.player.position,
            playerYaw: spectatedMate ? spectatedMate.camYaw : this.player.yaw,
            botPos: this.bot.position,
            botAlive: false,
            botAlertTimer: 0,
            opponents: this.radarBlips,
            grenades,
          },
          this.elapsed
        );
      } else if (this.gameMode === 'training') {
        this.radarBlips.length = 0;
        if (this.trainingTargetsEnabled) {
          const targets = this.trainingRange.targets;
          for (let i = 0; i < targets.length; i++) {
            const t = targets[i];
            this.radarBlips.push({
              pos: t.position,
              alive: t.alive,
              alertTimer: 0,
              teammate: false,
            });
          }
        }
        this.radar.render(
          {
            playerPos: this.player.position,
            playerYaw: this.player.yaw,
            botPos: this.bot.position,
            botAlive: false,
            botAlertTimer: 0,
            opponents: this.radarBlips,
            grenades,
          },
          this.elapsed
        );
      } else if (this.gameMode === 'bot') {
        this.radar.render(
          {
            playerPos: this.player.position,
            playerYaw: this.player.yaw,
            botPos: this.bot.position,
            botAlive: this.bot.alive,
            botAlertTimer: this.botAlertTimer,
            grenades,
          },
          this.elapsed
        );
      }

      this.updatePingHud(dt);
      this.updateHud(hudState.moveState, hudState.speed, weaponHud);
      this.updateBotLabel();
    } else {
      // Paused: keep remote & Host-simulated bots synced if online, freeze bot if offline
      if (this.gameMode === 'online' && this.onlineMatchActive) {
        if (this.net.hostSlot === this.net.slot && this.phase === 'playing') {
          this.updateOnlineBots(dt);
        }
        for (const rp of this.remotePlayers.values()) rp.update(dt);
      } else if (this.gameMode === 'bot') {
        this.bot.update(dt, this.player.position, this.player.getEyeY(), this.player.velocity, false);
      }
    }

    // Adaptive quality step-down only when gameplay genuinely struggles (38 / 28 FPS)
    if (this.isTouchHardware && this.phase === 'playing' && this.isLocked && rawDt > 0 && rawDt < 0.25) {
      if (this.perfWarmupTimer > 0) {
        this.perfWarmupTimer -= rawDt;
      } else if (this.qualityTier !== 'low') {
        this.perfSampleFrames += 1;
        this.perfSampleTime += rawDt;
        if (this.perfSampleTime >= 2.2) {
          const avgFps = this.perfSampleFrames / this.perfSampleTime;
          this.perfSampleFrames = 0;
          this.perfSampleTime = 0;
          if (this.qualityTier === 'high' && avgFps < 38) {
            this.applyQualityTier('balanced');
          } else if (this.qualityTier === 'balanced' && avgFps < 28) {
            this.applyQualityTier('low');
          }
        }
      }
    }

    const beforeRenderMs = performance.now();
    this.renderer.render(this.scene, this.camera);
    const afterRenderMs = performance.now();

    // FPS counter + optional tap-to-toggle telemetry readout
    this.fpsFrames += 1;
    this.fpsTimer += rawDt;
    this.diagCpuMsSum += beforeRenderMs - frameStartMs;
    this.diagRenderMsSum += afterRenderMs - beforeRenderMs;
    if (this.fpsTimer >= 0.4) {
      const fps = Math.round(this.fpsFrames / this.fpsTimer);
      this.refs.fpsCounter.textContent = `${fps} FPS`;
      if (this.diagOpen) {
        const avgRafMs = (this.fpsTimer / this.fpsFrames) * 1000;
        const avgCpuMs = this.diagCpuMsSum / this.fpsFrames;
        const avgRndMs = this.diagRenderMsSum / this.fpsFrames;
        const info = this.renderer.info.render;
        const canvasEl = this.renderer.domElement;
        const buf = `${canvasEl.width}x${canvasEl.height}`;
        const dpr = this.renderer.getPixelRatio().toFixed(2);
        const scrDpr = (window.devicePixelRatio || 1).toFixed(2);
        this.refs.perfDiag.textContent =
          `VER: v4-diag | TIER: ${this.qualityTier.toUpperCase()}\n` +
          `RAF: ${avgRafMs.toFixed(1)}ms | CPU: ${avgCpuMs.toFixed(1)}ms | RND: ${avgRndMs.toFixed(1)}ms\n` +
          `BUF: ${buf} (DPR ${dpr}/${scrDpr})\n` +
          `CALL: ${info.calls} | TRIS: ${info.triangles}\n` +
          `GPU: ${this.gpuShortName}`;
      }
      this.fpsFrames = 0;
      this.fpsTimer = 0;
      this.diagCpuMsSum = 0;
      this.diagRenderMsSum = 0;
    }
  };

  private updateOnlineBots(dt: number): void {
    if (this.onlineBots.size === 0 || this.net.hostSlot !== this.net.slot || this.phase !== 'playing') {
      return;
    }

    const safeDt = Math.max(0.008, dt);
    const zeroVel = new THREE.Vector3();
    for (const [slot, rp] of this.remotePlayers.entries()) {
      let prev = this.onlineRemotePrevPos.get(slot);
      let vel = this.onlineRemoteVel.get(slot);
      if (!prev) {
        prev = rp.position.clone();
        this.onlineRemotePrevPos.set(slot, prev);
      }
      if (!vel) {
        vel = new THREE.Vector3();
        this.onlineRemoteVel.set(slot, vel);
      }
      vel.subVectors(rp.position, prev).divideScalar(safeDt);
      if (vel.lengthSq() > 400) vel.set(0, 0, 0);
      prev.copy(rp.position);
    }

    const grenades = this.weapons.getGrenadePositions();
    this.onlineBotSendTimer += dt;
    const sendNet = this.onlineBotSendTimer >= 0.05;
    if (sendNet) this.onlineBotSendTimer = 0;

    for (const [botSlot, bot] of this.onlineBots.entries()) {
      const botInfo = this.roomPlayers.find((p) => p.slot === botSlot);
      if (!botInfo || !botInfo.alive || !bot.alive) continue;

      const enemyTeam: 0 | 1 = botInfo.team === 0 ? 1 : 0;
      const botEye = bot.getHeadCenter();

      interface BotTargetCand {
        slot: number;
        pos: THREE.Vector3;
        eyeY: number;
        vel: THREE.Vector3;
      }

      const candidates: BotTargetCand[] = [];

      if (
        !this.onlineSpectating &&
        !this.player.dead &&
        this.playerHp > 0 &&
        this.myTeam === enemyTeam
      ) {
        candidates.push({
          slot: this.net.slot,
          pos: this.player.position,
          eyeY: this.player.getEyeY(),
          vel: this.player.velocity,
        });
      }

      for (const p of this.roomPlayers) {
        if (p.slot === this.net.slot || p.slot === botSlot || p.team !== enemyTeam || !p.alive) {
          continue;
        }
        const rp = this.remotePlayers.get(p.slot);
        if (!rp || !rp.alive) continue;
        candidates.push({
          slot: p.slot,
          pos: rp.position,
          eyeY: rp.getHeadCenter().y,
          vel: this.onlineRemoteVel.get(p.slot) ?? zeroVel,
        });
      }

      let target: BotTargetCand | null = null;
      let bestScore = Infinity;
      for (const cand of candidates) {
        const dist = bot.position.distanceTo(cand.pos);
        const candEye = new THREE.Vector3(cand.pos.x, cand.eyeY, cand.pos.z);
        const los = hasLineOfSight(botEye, candEye, this.arena.colliders, this.arena.ramps);
        const score = dist - (los ? 1000 : 0);
        if (score < bestScore) {
          bestScore = score;
          target = cand;
        }
      }
      const botShot = target
        ? bot.update(dt, target.pos, target.eyeY, target.vel, true, grenades)
        : bot.update(dt, bot.position, bot.position.y + 1.8, zeroVel, false, grenades);

      // RemotePlayer.applyNetworkState expects camera yaw (0 faces -Z) and adds Math.PI internally
      const camYaw = bot.yaw - Math.PI;
      const camPitch = target
        ? THREE.MathUtils.clamp(
            Math.atan2(
              target.eyeY - (bot.position.y + 1.8),
              Math.max(1, Math.hypot(target.pos.x - bot.position.x, target.pos.z - bot.position.z))
            ),
            -0.75,
            0.75
          )
        : 0;
      const crouching = bot.isCrouchingOrSliding();
      const grounded = bot.isGroundedState();

      const botRp = this.remotePlayers.get(botSlot);
      if (botRp) {
        botRp.applyNetworkState(
          bot.position.x,
          bot.position.y,
          bot.position.z,
          camYaw,
          camPitch,
          crouching,
          grounded,
          'rifle'
        );
      }

      if (sendNet) {
        this.net.send({
          type: 'bot_state',
          slot: botSlot,
          round: this.roundNumber,
          x: Number(bot.position.x.toFixed(3)),
          y: Number(bot.position.y.toFixed(3)),
          z: Number(bot.position.z.toFixed(3)),
          yaw: Number(camYaw.toFixed(4)),
          pitch: Number(camPitch.toFixed(3)),
          weapon: 'rifle',
          crouch: crouching,
          grounded,
        });
      }

      if (botShot && target) {
        this.remoteAlertTimers.set(botSlot, 0.55);
        const shooterDist = this.camera.position.distanceTo(botShot.from);
        const shooterPan = this.computeStereoPan(botShot.from);
        this.audio.playBotShot(shooterDist, shooterPan);
        if (!botShot.hitPlayer || target.slot !== this.net.slot) {
          this.triggerBulletFlybyAudio(botShot.from, botShot.to, 210, false);
        }

        const isAllyBot = botInfo.team === this.myTeam;
        const tracerColor = isAllyBot ? 0x38bdf8 : botShot.headshot ? 0xfde047 : 0xf87171;
        const thickness = botShot.headshot ? 0.044 : 0.032;
        const shotDir = new THREE.Vector3().subVectors(botShot.to, botShot.from).normalize();
        const botWallHit = !botShot.hitPlayer ? botShot.worldHit : null;

        this.effects.spawnTracer(botShot.from, botShot.to, tracerColor, thickness, 0.11, {
          weapon: 'bot',
          onArrive: botWallHit
            ? () => {
                this.effects.spawnSurfaceImpact(
                  botWallHit.point,
                  botWallHit.normal,
                  botWallHit.material,
                  shotDir,
                  0.85
                );
                this.audio.playSurfaceImpact(
                  botWallHit.material,
                  this.camera.position.distanceTo(botWallHit.point)
                );
              }
            : undefined,
        });

        this.net.send({
          type: 'bot_shot',
          slot: botSlot,
          from: [botShot.from.x, botShot.from.y, botShot.from.z],
          to: [botShot.to.x, botShot.to.y, botShot.to.z],
          color: tracerColor,
          thickness,
          life: 0.11,
          weapon: 'rifle',
        });

        if (botShot.hitPlayer) {
          this.net.send({
            type: 'bot_hit',
            attackerSlot: botSlot,
            targetSlot: target.slot,
            damage: botShot.damage,
            headshot: botShot.headshot,
            weapon: 'RIFLE',
            fromPos: [bot.position.x, bot.position.y, bot.position.z],
          });
        }
      }
    }
  }

  private probeHttpPing(): void {
    if (this.httpPingInFlight) return;
    this.httpPingInFlight = true;
    const started = performance.now();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = ctrl ? window.setTimeout(() => ctrl.abort(), 4000) : 0;

    void fetch('/health?source=ping', {
      method: 'HEAD',
      cache: 'no-store',
      signal: ctrl?.signal,
    })
      .then((res) => {
        if (res.ok) {
          this.httpPingMs = Math.max(1, Math.round(performance.now() - started));
        } else {
          this.httpPingMs = null;
        }
      })
      .catch(() => {
        this.httpPingMs = null;
      })
      .finally(() => {
        if (timeoutId) window.clearTimeout(timeoutId);
        this.httpPingInFlight = false;
      });
  }

  private updatePingHud(dt: number): void {
    let rawMs: number | null = null;
    if (this.net.connected) {
      rawMs = this.net.pingMs > 0 ? this.net.pingMs : this.httpPingMs;
    } else {
      this.httpPingTimer -= dt;
      if (this.httpPingTimer <= 0) {
        this.httpPingTimer = 2.5;
        this.probeHttpPing();
      }
      rawMs = this.httpPingMs;
    }

    const ms = rawMs !== null ? Math.max(1, Math.round(rawMs / 2)) : null;

    const nextText = ms !== null ? `${ms} ms` : '-- ms';
    const nextTier: '' | 'good' | 'warn' | 'bad' =
      ms === null ? '' : ms < 70 ? 'good' : ms < 140 ? 'warn' : 'bad';

    if (this.lastPingText !== nextText) {
      this.lastPingText = nextText;
      this.refs.pingCounter.textContent = nextText;
    }
    if (this.lastPingTier !== nextTier) {
      this.lastPingTier = nextTier;
      this.refs.pingCounter.classList.toggle('ping-good', nextTier === 'good');
      this.refs.pingCounter.classList.toggle('ping-warn', nextTier === 'warn');
      this.refs.pingCounter.classList.toggle('ping-bad', nextTier === 'bad');
    }
  }

  private updateBotLabel(): void {
    if (this.gameMode === 'training' || this.respawnHideTimer > 0) {
      this.refs.botLabel.classList.add('hidden');
      for (const entry of this.remoteLabels.values()) entry.root.classList.add('hidden');
      return;
    }
    if (this.gameMode === 'online') {
      this.refs.botLabel.classList.add('hidden');
      if (!this.onlineMatchActive) {
        for (const entry of this.remoteLabels.values()) entry.root.classList.add('hidden');
        return;
      }
      for (const [slot, rp] of this.remotePlayers.entries()) {
        let entry = this.remoteLabels.get(slot);
        if (!entry) {
          const root = document.createElement('div');
          root.className = 'bot-label hidden';
          const nameEl = document.createElement('span');
          nameEl.className = 'bot-name';
          const track = document.createElement('div');
          track.className = 'bot-hp-track';
          const fillEl = document.createElement('div');
          fillEl.className = 'bot-hp-fill';
          track.appendChild(fillEl);
          root.append(nameEl, track);
          this.refs.remoteLabels.appendChild(root);
          entry = { root, nameEl, fillEl, lastName: '', lastHp: -1, lastIsAlly: null };
          this.remoteLabels.set(slot, entry);
        }
        if (!rp.alive || (this.onlineSpectating && slot === this.spectateSlot)) {
          entry.root.classList.add('hidden');
          continue;
        }
        this.projVec.copy(rp.getHeadCenter());
        this.projVec.y += 0.64;
        this.projVec.project(this.camera);
        if (this.projVec.z > 1 || this.projVec.z < -1) {
          entry.root.classList.add('hidden');
          continue;
        }
        const x = (this.projVec.x * 0.5 + 0.5) * window.innerWidth;
        const y = (-this.projVec.y * 0.5 + 0.5) * window.innerHeight;
        if (x < -40 || x > window.innerWidth + 40 || y < -40 || y > window.innerHeight + 40) {
          entry.root.classList.add('hidden');
          continue;
        }
        if (entry.lastName !== rp.displayName) {
          entry.lastName = rp.displayName;
          entry.nameEl.textContent = rp.displayName;
        }
        entry.root.classList.remove('hidden');
        entry.root.classList.toggle('ally', rp.isTeammate);
        entry.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        const hpPct = Math.round(Math.max(0, (rp.hp / rp.maxHp) * 100));
        if (entry.lastHp !== hpPct || entry.lastIsAlly !== rp.isTeammate) {
          entry.lastHp = hpPct;
          entry.lastIsAlly = rp.isTeammate;
          entry.fillEl.style.width = `${hpPct}%`;
          entry.fillEl.style.background = rp.isTeammate
            ? 'linear-gradient(90deg, #0284c7, #38bdf8)'
            : 'linear-gradient(90deg, #b91c1c, #ef4444, #ff5252)';
        }
      }
      return;
    }

    if (this.gameMode !== 'bot') {
      this.refs.botLabel.classList.add('hidden');
      return;
    }

    // Bot mode (single label — enemy health bar ALWAYS red!)
    const alive = this.bot.alive;
    const hp = this.bot.hp;
    const maxHp = this.bot.maxHp;

    if (!alive) {
      this.refs.botLabel.classList.add('hidden');
      return;
    }
    this.projVec.copy(this.bot.getHeadCenter());
    this.projVec.y += 0.64;
    this.projVec.project(this.camera);

    if (this.projVec.z > 1 || this.projVec.z < -1) {
      this.refs.botLabel.classList.add('hidden');
      return;
    }

    const x = (this.projVec.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.projVec.y * 0.5 + 0.5) * window.innerHeight;
    if (x < -40 || x > window.innerWidth + 40 || y < -40 || y > window.innerHeight + 40) {
      this.refs.botLabel.classList.add('hidden');
      return;
    }

    const nextName = 'RIVAL BOT';
    if (this.botNameEl && this.lastBotName !== nextName) {
      this.lastBotName = nextName;
      this.botNameEl.textContent = nextName;
    }
    this.refs.botLabel.classList.remove('hidden');
    this.refs.botLabel.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    const hpPct = Math.round(Math.max(0, (hp / maxHp) * 100));
    if (this.lastBotHpPct !== hpPct) {
      this.lastBotHpPct = hpPct;
      this.refs.botHpFill.style.width = `${hpPct}%`;
      this.refs.botHpFill.style.background = 'linear-gradient(90deg, #b91c1c, #ef4444, #ff5252)';
    }
  }

  private updateHud(
    state: MoveState,
    speed: number,
    weaponHud: ReturnType<WeaponManager['update']>
  ): void {
    if (this.lastMoveState !== state) {
      this.lastMoveState = state;
      const el = this.refs.moveState;
      el.textContent = STATE_LABELS[state];
      el.classList.toggle('sliding', state === 'slide');
      el.classList.toggle('air', state === 'air');
    }

    const speedText = `${speed.toFixed(1)} m/s`;
    if (this.lastSpeedText !== speedText) {
      this.lastSpeedText = speedText;
      this.refs.speedMeter.textContent = speedText;
    }

    // Crosshair & Sniper scope
    this.refs.scopeOverlay.classList.toggle('hidden', !weaponHud.scoped || this.player.dead);
    this.refs.crosshair.classList.toggle('hidden', weaponHud.scoped || this.player.dead);
    const gapText = `${(5 + Math.min(10, speed * 0.45)).toFixed(1)}px`;
    if (this.lastGapText !== gapText) {
      this.lastGapText = gapText;
      this.refs.crosshair.style.setProperty('--gap', gapText);
    }

    // Weapon ammo card
    const def = weaponHud.activeDef;
    if (this.lastWeaponName !== def.name) {
      this.lastWeaponName = def.name;
      this.refs.weaponName.textContent = def.name;
    }
    const magText = def.kind === 'melee' ? '∞' : String(weaponHud.mag);
    const resText =
      def.kind === 'melee'
        ? ''
        : def.kind === 'grenade'
          ? this.weapons.infiniteAmmo
            ? '∞'
            : 'TA'
          : this.weapons.infiniteAmmo
            ? '∞'
            : String(weaponHud.reserve);
    if (this.lastAmmoMag !== magText) {
      this.lastAmmoMag = magText;
      this.refs.ammoMag.textContent = magText;
    }
    if (this.lastAmmoRes !== resText) {
      this.lastAmmoRes = resText;
      this.refs.ammoRes.textContent = resText;
    }

    this.refs.reloadTrack.classList.toggle('hidden', !weaponHud.reloading);
    if (weaponHud.reloading) {
      const reloadPct = Math.round(weaponHud.reloadProgress * 100);
      if (this.lastReloadPct !== reloadPct) {
        this.lastReloadPct = reloadPct;
        this.refs.reloadFill.style.width = `${reloadPct}%`;
      }
    } else {
      this.lastReloadPct = -1;
    }

    this.refs.dashHint.classList.toggle('hidden', def.id !== 'katana');
    if (def.id === 'katana') {
      this.refs.dashHint.textContent =
        weaponHud.dashCooldownRatio <= 0 ? 'RMB: DASH TAYYOR' : 'DASH TIKLANMOQDA...';
    }
    this.refs.scopeHint.classList.toggle('hidden', def.id !== 'sniper');
    if (this.useTouch()) {
      const nextAlt = def.id === 'sniper' ? 'SCOPE' : def.id === 'katana' ? 'DASH' : null;
      if (this.lastAltLabel !== nextAlt) {
        this.lastAltLabel = nextAlt;
        this.touch.setAltLabel(nextAlt);
      }
    }

    // Update weapon slot strip (dirty-checked)
    const activeChanged = this.lastActiveSlot !== weaponHud.activeId;
    if (activeChanged) this.lastActiveSlot = weaponHud.activeId;
    for (const id of WEAPON_ORDER) {
      const slot = this.slotEls[id];
      if (activeChanged) slot.root.classList.toggle('active', id === weaponHud.activeId);
      const wDef = WEAPONS[id];
      const wAmmo = weaponHud.ammoById[id];
      const slotTxt = wDef.kind === 'melee' ? '∞' : String(wAmmo.mag);
      if (this.lastSlotAmmo[id] !== slotTxt) {
        this.lastSlotAmmo[id] = slotTxt;
        slot.ammo.textContent = slotTxt;
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.presenceReconnectTimer) {
      window.clearTimeout(this.presenceReconnectTimer);
      this.presenceReconnectTimer = 0;
    }
    cancelAnimationFrame(this.rafId);
    this.unlockGameKeyboard();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onGlobalKeyDown, { capture: true });
    window.removeEventListener('keyup', this.onGlobalKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    window.removeEventListener('mousedown', this.onSpectateMouseDown);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', this.onFullscreenChange);
    this.refs.playBtn.removeEventListener('click', this.onPlayClick);
    this.refs.restartBtn.removeEventListener('click', this.onRestartClick);
    this.refs.lobbyBtn.removeEventListener('click', this.onLobbyClick);
    this.detachPlayerInput();
    this.detachWeaponInput();
    this.touch.dispose();
    this.gyro.dispose();
    this.net.disconnect();
    this.trainingRange.dispose();
    this.lobbyStage.dispose();
    this.envRT?.dispose();
    this.pmrem?.dispose();
    this.ambientMotes.geometry.dispose();
    (this.ambientMotes.material as THREE.Material).dispose();
    this.renderer.dispose();
  }
}
