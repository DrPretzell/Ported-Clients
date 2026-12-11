export type Loader = "vanilla" | "fabric";
export type Edition = "java" | "web";
export type AccountKind = "offline" | "microsoft";

export interface OfflineAccount {
  id: string;
  kind: "offline";
  name: string;
  uuid: string;
  /** The address entered at registration. Local only. */
  email: string;
  /** PBKDF2-SHA256 hash; the password itself is never stored. */
  passwordHash: string;
  passwordSalt: string;
  createdAt: number;
}

export interface MicrosoftAccount {
  id: string;
  kind: "microsoft";
  name: string;
  uuid: string;
  expiresAt: number;
  owns: boolean;
}

export type Account = OfflineAccount | MicrosoftAccount;

export interface AccountRef {
  kind: AccountKind;
  id: string;
}

export interface Instance {
  id: string;
  name: string;
  versionId: string;
  loader: Loader;
  loaderVersion: string;
  platformId: string;
  memoryMb: number;
  createdAt: number;
  lastPlayed?: number;
  width?: number;
  height?: number;
  fullscreen?: boolean;
  jvmArgs?: string;
  gameArgs?: string;
  javaPath?: string;
}

export interface ServerEntry {
  id: string;
  name: string;
  address: string;
  edition: Edition;
  note?: string;
  createdAt: number;
}

export interface Settings {
  offlineMode: boolean;
  defaultMemoryMb: number;
  javaPath: string;
  reduceMotion: boolean;
}

export interface PersistedState {
  version: 2;
  accounts: OfflineAccount[];
  active: AccountRef | null;
  instances: Instance[];
  servers: ServerEntry[];
  settings: Settings;
}

export interface PlanFile {
  kind: string;
  name: string;
  relPath: string;
  url?: string;
  size: number;
  sha1?: string | null;
  extract?: boolean;
}

export interface PlanTotals {
  assets: number;
  libraries: number;
  natives: number;
  client: number;
  logging: number;
  all: number;
}

export interface PlanCounts {
  files: number;
  assets: number;
  libraries: number;
  natives: number;
  excludedLibraries: number;
}

export interface PlanSummary {
  versionId: string;
  mainClass: string;
  type?: string;
  javaMajor?: number | null;
  assetIndex?: { id: string; count: number; bytes: number } | null;
  files: PlanFile[];
  totals: PlanTotals;
  counts: PlanCounts;
  warnings: string[];
  platform?: { id: string; label: string };
}

export interface CheckResult {
  total: number;
  totalBytes: number;
  present: number;
  presentBytes: number;
  missing: number;
  missingBytes: number;
  missingList: PlanFile[];
}

export interface PlanRequest {
  versionId: string;
  loader: Loader;
  loaderVersion: string;
  platformId: string;
}

export interface LaunchCosmetics {
  skin: "steve" | "alex" | "custom";
  cape: string;
  /** For a custom body: an https sheet URL or a data: PNG the bridge writes. */
  skinUrl?: string;
  skinName?: string;
}

export interface LaunchRequest extends PlanRequest {
  instanceId: string;
  sessionId?: string;
  offlineName?: string;
  offlineUuid?: string;
  javaPath?: string;
  settings: Record<string, unknown>;
  /** Staged into the instance before launch; absent means "no override". */
  cosmetics?: LaunchCosmetics;
}

export interface BridgeJava {
  path: string;
  major: number;
  arch: string;
  raw: string;
}

export interface EngineStatus {
  installed: boolean;
  entry?: string | null;
  dir?: string;
  files: number;
  bytes: number;
  updatedAt?: number | null;
  topLevel?: string[];
  largest?: { name: string; size: number }[];
  origin?: string | null;
  importedFiles?: number;
}


export interface Health {
  ok: boolean;
  name?: string;
  version: string;
  host: { platform: string; arch: string; ramMb: number; cores: number };
  home: string;
  java: BridgeJava[];
  accounts: MicrosoftAccount[];
  engineOrigin?: string | null;
  engine?: { installed: boolean; files: number; bytes: number; entry: string | null };
  platforms: { id: string; label: string }[];
}

export interface CommandPreview {
  commandLine: string;
  args: string[];
  java: { path: string; major: number; arch: string };
  missing: string[];
  droppedFlags: string[];
  gameDir: string;
  account: { username: string; kind: AccountKind };
}

export interface ModFile {
  name: string;
  bytes: number;
  disabled: boolean;
  at: number;
  /** Read from the jar's fabric.mod.json, when it has one. */
  id?: string;
  title?: string;
  version?: string;
  description?: string;
}

export interface InstalledMod {
  name: string;
  title: string;
  versionNumber: string;
  projectId: string;
}

export interface ModInstallResult {
  mods: ModFile[];
  installed: InstalledMod & { dependencies: InstalledMod[] };
  warnings: string[];
}

export interface Progress {
  phase?: string;
  doneFiles?: number;
  totalFiles?: number;
  downloadedFiles?: number;
  pendingFiles?: number;
  doneBytes?: number;
  totalBytes?: number;
  current?: string;
}

export interface VersionEntry {
  id: string;
  type: string;
  url: string;
  time?: string;
  releaseTime?: string;
}

export interface Manifest {
  latest?: { release: string; snapshot: string };
  versions: VersionEntry[];
}

export interface VersionInfo {
  id: string;
  type?: string;
  javaMajor: number;
  releaseTime?: string;
}

export interface JobLog {
  seq: number;
  level: string;
  line: string;
}

export interface JobFeed {
  id: string;
  kind: string;
  status: "running" | "done" | "error" | "cancelled";
  phase: string;
  message: string;
  lines: JobLog[];
  progress: Progress | null;
  lastSeq: number;
}
