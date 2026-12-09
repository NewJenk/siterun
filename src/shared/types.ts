/** Everything the three processes agree on. No Electron and no DOM here. */

import type {
	PreviewBounds,
	PreviewDestination,
	PreviewLoginResult,
	PreviewNavigateResult,
	PreviewState
} from './preview';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface Preferences {
	/** How the window is painted. `system` follows the operating system. */
	theme: ThemePreference;
	/** Check the update feed when the app starts. */
	checkForUpdates: boolean;
	/** Where the folder picker starts when adding a site. */
	defaultSiteDirectory: string | null;
	/** The site that was open when the app was last closed. */
	lastSiteId: string | null;
	/** Keep the site page in its distraction-free view until it is turned off. */
	quietMode: boolean;
}

export interface Site {
	id: string;
	name: string;
	path: string;
	/** Whether the folder at `path` is gone, e.g. after a rename outside the app. */
	missing: boolean;
	url: string;
	port: number;
	running: boolean;
	phpVersion: string;
	/** Read from the site's own `version.php`, so it is right even if the CLI is not running. */
	wpVersion: string | null;
	customDomain: string | null;
	enableHttps: boolean;
	adminUsername: string;
	adminPassword: string | null;
	adminEmail: string | null;
	isWpAutoUpdating: boolean;
	enableXdebug: boolean;
	enableDebugLog: boolean;
	enableDebugDisplay: boolean;
	enableScriptDebug: boolean;
	environmentType: string | null;
	autoStart: boolean;
	sortOrder: number;
	/** The operation holding the site, if another surface started one. */
	operation: string | null;
}

export type SiteSource =
	| { kind: 'blank' }
	| { kind: 'blueprint-file'; filePath: string }
	| { kind: 'backup'; backupPath: string };

export interface LocateSiteResult {
	/** How many sites the chosen folder repaired. */
	relinked: number;
}

export type MenuCommand = 'new-site' | 'join-site' | 'settings' | 'about';

export interface CreateSiteParams {
	name: string;
	/** The directory the site itself goes in, not its parent. */
	path: string;
	wpVersion: string;
	phpVersion: string;
	source: SiteSource;
	customDomain: string | null;
	enableHttps: boolean;
	adminEmail: string | null;
	adminUsername: string | null;
	adminPassword: string | null;
}

export interface SiteSettingsPatch {
	name?: string;
	phpVersion?: string;
	wpVersion?: string;
	/** An empty string removes the custom domain. */
	customDomain?: string;
	enableHttps?: boolean;
	enableXdebug?: boolean;
	enableDebugLog?: boolean;
	enableDebugDisplay?: boolean;
	enableScriptDebug?: boolean;
	environmentType?: string;
	adminEmail?: string;
	adminUsername?: string;
	adminPassword?: string;
}

export type ExportMode = 'full' | 'content' | 'db';

export interface ExportRequest {
	siteId: string;
	mode: ExportMode;
	destination: string;
}

export interface WpCliResult {
	exitCode: number;
	stdout: string;
	stderr: string;
}

export interface VersionOption {
	value: string;
	label: string;
}

export interface CliCandidate {
	path: string;
	exists: boolean;
}

export interface AppInfo {
	version: string;
	platform: 'darwin' | 'win32' | 'linux' | string;
	cliReady: boolean;
	cliPath: string | null;
	cliSearched: CliCandidate[];
	/** Where the app keeps its settings, logs and preferences. */
	userDataPath: string;
	/** The user's home folder, so paths can be shown as `~/siterun/…`. */
	homePath: string;
}

export interface UpdateInfo {
	version: string;
	url: string;
	notes: string | null;
}

export type ProgressStatus = 'start' | 'progress' | 'success' | 'warning' | 'error';

export interface OperationProgress {
	id: string;
	siteId: string | null;
	label: string;
	message: string;
	status: ProgressStatus;
	done: boolean;
}

export interface DeleteResult {
	warnings: string[];
}

export interface DatabaseColumn {
	name: string;
	type: string;
	primaryKey: boolean;
	notNull: boolean;
}

export interface DatabaseTable {
	name: string;
	rows: number;
	columns: DatabaseColumn[];
}

export interface DatabaseSummary {
	siteId: string;
	path: string;
	size: number;
	modified: number;
	tables: DatabaseTable[];
}

export type DatabaseCell = string | number | boolean | null;

export type DatabaseRow = Record< string, DatabaseCell >;

export interface DatabaseRowsOptions {
	offset: number;
	limit: number;
	search?: string;
	orderBy?: string | null;
	direction?: 'asc' | 'desc';
}

export interface DatabaseRows {
	table: string;
	columns: DatabaseColumn[];
	rows: DatabaseRow[];
	total: number;
	offset: number;
	limit: number;
}

export interface DatabaseQueryResult {
	columns: string[];
	rows: DatabaseRow[];
	rowsAffected: number;
	truncated: boolean;
	durationMs: number;
}

export interface DatabaseBackup {
	path: string;
	size: number;
}

export interface DatabaseExportRequest {
	siteId: string;
	destination: string;
}

export interface DatabaseDropRequest {
	siteId: string;
	table: string;
	confirmation: string;
}

export type SqlMode = 'read' | 'write';

/**
 * Where a theme or plugin comes from. A join package carries the ones it can
 * and names the rest, so the person joining knows what they still need.
 */
export type JoinSource =
	| { type: 'wordpress.org'; slug: string; version?: string; fallback?: 'manual' }
	| { type: 'url'; url: string; sha256?: string }
	| { type: 'licensed'; product: string }
	| { type: 'manual'; slug?: string; version?: string };

export interface JoinManifestTheme {
	stylesheet: string;
	name?: string;
	version?: string;
	hash?: string;
	files?: Record< string, string >;
	source?: JoinSource;
	parent?: Omit< JoinManifestTheme, 'parent' >;
}

export interface JoinManifestPlugin {
	file: string;
	name?: string;
	version?: string;
	source?: JoinSource;
}

export interface JoinManifest {
	format: 1;
	generator?: string;
	generated_at?: string;
	site?: {
		id?: string;
		title?: string;
		url?: string;
	};
	wordpress?: string;
	php?: string;
	theme: JoinManifestTheme;
	plugins: JoinManifestPlugin[];
	permalinks?: string;
	post_types?: string[];
	content?: {
		repo?: string;
		branch?: string;
		/** Whether the package carries the repository token. */
		access?: 'included' | 'separate';
	};
	starter?: null | {
		url?: string;
		sha256?: string;
	};
}

/** What a `.staticscope` file actually carries, as opposed to what it names. */
export interface JoinPackageFiles {
	starter: boolean;
	/** Whether access.json, with the repository token, is in the package. */
	access: boolean;
	/** Stylesheets bundled in the package, the parent theme included. */
	themes: string[];
	/** Plugin directories bundled in the package. */
	plugins: string[];
}

export interface JoinPackageSummary {
	path: string;
	manifest: JoinManifest;
	files: JoinPackageFiles;
	/** Uncompressed size of the parts worth showing, for the preview. */
	bytes: number;
}

export type JoinPlanStatus = 'included' | 'install' | 'key' | 'manual';

export interface JoinPlanItem {
	kind: 'theme' | 'plugin' | 'wordpress' | 'php' | 'starter' | 'content';
	name: string;
	detail: string;
	status: JoinPlanStatus;
}

export interface JoinPreview extends JoinPackageSummary {
	plan: JoinPlanItem[];
	/** Set when the package names a repository but access is not included. */
	needsToken: boolean;
}

export interface JoinSiteParams {
	packagePath: string;
	name: string;
	path: string;
	/** A StaticScope licence key, used to download the core plugin and add-ons. */
	licenceKey: string | null;
	/** A Git token for the content repository. Never stored by siterun. */
	gitToken: string | null;
	/** Plugin zips the person supplied instead of a licence key. */
	productZips: string[];
}

export interface JoinSiteResult {
	site: Site;
	/** What still needs a person, such as a plugin with no known source. */
	warnings: string[];
	/** Whether the package named a content repository at all. */
	content: boolean;
	/** Whether StaticScope and Content Sync ended up on the site. */
	staticscope: boolean;
	sync: boolean;
	connected: boolean;
	synced: boolean;
}

/** What the StaticScope plugin and its Content Sync add-on are doing. */
export interface StaticScopeStatus {
	installed: boolean;
	active: boolean;
	syncInstalled: boolean;
	syncActive: boolean;
	configured: boolean;
	repository: string | null;
	branch: string | null;
	changes: number;
	conflicts: number;
	lastSynced: string | null;
	error: string | null;
}

export interface ShareSiteParams {
	siteId: string;
	destination: string;
	/** The starter carries users, settings and menus, and the whole database. */
	includeStarter: boolean;
}


/** The surface the preload script exposes on `window.siterun`. */
export interface SiterunApi {
	getAppInfo: () => Promise< AppInfo >;
	getSites: () => Promise< Site[] >;
	createSite: ( params: CreateSiteParams ) => Promise< Site >;
	startSite: ( siteId: string ) => Promise< Site | null >;
	stopSite: ( siteId: string ) => Promise< Site | null >;
	deleteSite: ( siteId: string, deleteFiles: boolean ) => Promise< DeleteResult >;
	updateSite: ( siteId: string, patch: SiteSettingsPatch ) => Promise< Site | null >;
	importSite: ( siteId: string, backupPath: string ) => Promise< Site | null >;
	exportSite: ( request: ExportRequest ) => Promise< string >;

	inspectJoinPackage: ( packagePath: string ) => Promise< JoinPreview >;
	joinSite: ( params: JoinSiteParams ) => Promise< JoinSiteResult >;
	shareSite: ( params: ShareSiteParams ) => Promise< string >;
	staticscopeStatus: ( siteId: string ) => Promise< StaticScopeStatus >;
	openStaticScope: ( siteId: string ) => Promise< void >;
	chooseJoinPackage: () => Promise< string | null >;
	chooseProductZips: () => Promise< string[] >;
	chooseShareDestination: ( suggestedName: string ) => Promise< string | null >;

	openDatabase: ( siteId: string ) => Promise< DatabaseSummary >;
	refreshDatabase: ( siteId: string ) => Promise< DatabaseSummary >;
	databaseRows: (
		siteId: string,
		table: string,
		options: DatabaseRowsOptions
	) => Promise< DatabaseRows >;
	runDatabaseQuery: (
		siteId: string,
		sql: string,
		mode: SqlMode
	) => Promise< DatabaseQueryResult >;
	backupDatabase: ( siteId: string ) => Promise< DatabaseBackup >;
	enableDatabaseWrite: ( siteId: string ) => Promise< DatabaseBackup >;
	disableDatabaseWrite: ( siteId: string ) => Promise< void >;
	exportDatabase: ( request: DatabaseExportRequest ) => Promise< string >;
	dropDatabaseTable: ( request: DatabaseDropRequest ) => Promise< void >;
	closeDatabase: ( siteId: string ) => Promise< void >;

	chooseFolder: ( defaultPath?: string | null ) => Promise< string | null >;
	chooseBackupFile: () => Promise< string | null >;
	chooseBlueprintFile: () => Promise< string | null >;
	chooseExportDestination: ( suggestedName: string ) => Promise< string | null >;
	chooseDatabaseDestination: ( suggestedName: string ) => Promise< string | null >;

	getWordPressVersions: () => Promise< VersionOption[] >;

	openSite: ( siteId: string, destination: 'site' | 'admin' ) => Promise< void >;
	locateSite: ( siteId: string, folderPath: string ) => Promise< LocateSiteResult >;
	openPreview: ( siteId: string, destination: PreviewDestination ) => Promise< PreviewState >;
	closePreview: () => Promise< void >;
	getPreviewState: () => Promise< PreviewState | null >;
	previewBack: () => Promise< void >;
	previewForward: () => Promise< void >;
	previewReload: () => Promise< void >;
	previewNavigate: ( value: string ) => Promise< PreviewNavigateResult >;
	setPreviewBounds: ( bounds: PreviewBounds ) => Promise< void >;
	previewLogin: () => Promise< PreviewLoginResult >;
	setPreviewOverlay: ( open: boolean ) => Promise< void >;
	openExternal: ( url: string ) => Promise< void >;
	revealSite: ( siteId: string ) => Promise< void >;
	openTerminal: ( siteId: string ) => Promise< void >;
	copyText: ( text: string ) => Promise< void >;
	runWpCli: ( siteId: string, args: string[] ) => Promise< WpCliResult >;

	getPreferences: () => Promise< Preferences >;
	setPreferences: ( patch: Partial< Preferences > ) => Promise< Preferences >;
	checkForUpdates: () => Promise< UpdateInfo | null >;

	onSitesChanged: ( listener: () => void ) => () => void;
	onProgress: ( listener: ( progress: OperationProgress ) => void ) => () => void;
	onPreferencesChanged: ( listener: ( preferences: Preferences ) => void ) => () => void;
	onMenuCommand: ( listener: ( command: MenuCommand ) => void ) => () => void;
	rendererReady: () => Promise< void >;
	onPreviewState: ( listener: ( state: PreviewState | null ) => void ) => () => void;
}
