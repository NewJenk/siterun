/**
 * Join a StaticScope site: create a local WordPress that matches the team's
 * environment, install what the package carries, and connect the content.
 *
 * The package decides what to install, never where to install it. Every path
 * comes from siterun, and every version string is checked before it reaches
 * WP-CLI.
 */

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	JoinDataError,
	isPluginFile,
	isStylesheet
} from '@shared/join-schema';
import type {
	JoinManifest,
	JoinPackageFiles,
	JoinPackageSummary,
	JoinPlanItem,
	JoinPreview,
	JoinSiteParams,
	JoinSiteResult,
	OperationProgress,
	SiteSource
} from '@shared/types';
import { CliError, runCli } from './cli';
import {
	closeJoinPackage,
	openJoinPackage,
	readJoinPackageManifest
} from './join-package';
import {
	downloadLicenceProduct,
	fetchLicenceProducts,
	normalizeLicenceKey
} from './licence';
import { createSite, findSite, validateSiteName } from './sites';

const SUPPORTED_PHP = [ '8.5', '8.4', '8.3', '8.2' ];
const WORDPRESS_VERSION = /^(latest|nightly|\d+\.\d+(\.\d+)?([.-][\w.-]+)?)$/;
const SYNC_PLUGIN_DIR = 'staticscope-addon-sync';
const CORE_PLUGIN_FILE = 'staticscope/staticscope.php';

type Sink = ( progress: OperationProgress ) => void;

function step( siteId: string, sink?: Sink ) {
	const id = randomUUID();
	return ( message: string, done = false ) => {
		sink?.( {
			id,
			siteId,
			label: 'Joining the site',
			message,
			status: done ? 'success' : 'progress',
			done
		} );
	};
}

function pluginDirectory( file: string ): string {
	return file.split( '/' )[ 0 ] ?? '';
}

function themeSourceLabel( source: JoinManifest[ 'theme' ][ 'source' ] ): JoinPlanItem[ 'status' ] {
	if ( source?.type === 'wordpress.org' ) {
		return 'install';
	}
	if ( source?.type === 'licensed' ) {
		return 'key';
	}
	return 'manual';
}

function buildPlan( manifest: JoinManifest, files: JoinPackageFiles ): JoinPlanItem[] {
	const plan: JoinPlanItem[] = [];
	const bundledThemes = new Set( files.themes );
	const bundledPlugins = new Set( files.plugins );

	const themeVersion = manifest.theme.version ? ` ${ manifest.theme.version }` : '';
	const themeBundled = bundledThemes.has( manifest.theme.stylesheet );
	let themeDetail = 'Ask the team for the theme';

	if ( themeBundled ) {
		themeDetail = 'Bundled with the package';
	} else if ( manifest.theme.source?.type === 'wordpress.org' ) {
		themeDetail = `WordPress.org${ themeVersion }`;
	} else if ( manifest.theme.source?.type === 'licensed' ) {
		themeDetail = 'Comes with your StaticScope licence';
	}

	plan.push( {
		kind: 'theme',
		name: manifest.theme.name || manifest.theme.stylesheet,
		detail: themeDetail,
		status: themeBundled ? 'included' : themeSourceLabel( manifest.theme.source )
	} );

	const parent = manifest.theme.parent;
	if ( parent ) {
		const parentBundled = bundledThemes.has( parent.stylesheet );
		plan.push( {
			kind: 'theme',
			name: parent.name || parent.stylesheet,
			detail: parentBundled ? 'Bundled parent theme' : 'Needed by the child theme',
			status: parentBundled ? 'included' : 'install'
		} );
	}

	for ( const plugin of manifest.plugins ) {
		const directory = pluginDirectory( plugin.file );
		const bundled = bundledPlugins.has( directory );
		const source = plugin.source;
		let status: JoinPlanItem[ 'status' ] = 'manual';
		let detail = 'No source in the package';

		if ( bundled ) {
			status = 'included';
			detail = 'Bundled with the package';
		} else if ( source?.type === 'licensed' ) {
			status = 'key';
			detail = 'Comes with your StaticScope licence';
		} else if ( source?.type === 'wordpress.org' ) {
			status = 'install';
			detail = `WordPress.org${ plugin.version ? ` ${ plugin.version }` : '' }`;
		} else if ( source?.type === 'url' ) {
			status = 'manual';
			detail = 'Not downloaded by siterun yet';
		}

		plan.push( {
			kind: 'plugin',
			name: plugin.name || directory,
			detail,
			status
		} );
	}

	if ( files.starter ) {
		plan.push( {
			kind: 'starter',
			name: 'Starter site',
			detail: 'Users, menus and settings are imported once',
			status: 'included'
		} );
	}

	plan.push( {
		kind: 'wordpress',
		name: `WordPress ${ manifest.wordpress ?? 'latest' }`,
		detail: 'Created at the team’s version when it is supported',
		status: 'install'
	} );

	if ( manifest.php ) {
		const supported = SUPPORTED_PHP.includes( manifest.php.split( '.' ).slice( 0, 2 ).join( '.' ) );
		plan.push( {
			kind: 'php',
			name: `PHP ${ manifest.php }`,
			detail: supported ? 'Bundled with siterun' : 'Uses the closest PHP siterun bundles',
			status: supported ? 'install' : 'manual'
		} );
	}

	if ( manifest.content?.repo ) {
		plan.push( {
			kind: 'content',
			name: 'Content sync',
			detail: `${ manifest.content.repo }${ manifest.content.branch ? ` (${ manifest.content.branch })` : '' }`,
			status: 'install'
		} );
	}

	return plan;
}

export async function inspectJoinPackage( packagePath: string ): Promise< JoinPreview > {
	const summary: JoinPackageSummary = await readJoinPackageManifest( packagePath );

	return {
		...summary,
		plan: buildPlan( summary.manifest, summary.files ),
		needsToken: Boolean( summary.manifest.content?.repo )
	};
}

function pickWordPressVersion( value: string | undefined ): string {
	return value && WORDPRESS_VERSION.test( value ) ? value : 'latest';
}

function pickPhpVersion( value: string | undefined ): string {
	const short = value?.split( '.' ).slice( 0, 2 ).join( '.' );
	return short && SUPPORTED_PHP.includes( short ) ? short : '8.4';
}

async function wp( sitePath: string, args: string[], env?: Record< string, string > ): Promise< string > {
	try {
		return await runCli< string >( [ 'wp', '--path', sitePath, ...args ], {
			timeoutMs: 5 * 60 * 1000,
			textResult: true,
			env
		} );
	} catch ( error ) {
		if ( error instanceof CliError ) {
			const message = ( error.stderr || error.message ).replace( /^Error:\s*/, '' ).trim();
			throw new JoinDataError( message || 'WP-CLI could not finish that step.' );
		}
		throw error;
	}
}

interface InstalledPlugin {
	name: string;
	status: string;
}

async function pluginList( sitePath: string ): Promise< InstalledPlugin[] > {
	try {
		const raw = await wp( sitePath, [ 'plugin', 'list', '--format=json' ] );
		const parsed = JSON.parse( raw ) as unknown;
		if ( ! Array.isArray( parsed ) ) {
			return [];
		}
		return parsed
			.filter( ( entry ): entry is InstalledPlugin => {
				return (
					typeof entry === 'object' &&
					entry !== null &&
					typeof ( entry as InstalledPlugin ).name === 'string'
				);
			} )
			.map( ( entry ) => ( { name: entry.name, status: String( entry.status ?? '' ) } ) );
	} catch {
		return [];
	}
}

async function installTheme(
	sitePath: string,
	manifest: JoinManifest,
	paths: { themes: Record< string, string > },
	warnings: string[]
): Promise< void > {
	const installZip = async ( zip: string ) => {
		await wp( sitePath, [ 'theme', 'install', zip, '--force' ] );
	};

	const installFromWordPress = async ( stylesheet: string, version?: string ) => {
		const args = [ 'theme', 'install', stylesheet, '--force' ];
		if ( version && WORDPRESS_VERSION.test( version ) ) {
			args.push( `--version=${ version }` );
		}
		await wp( sitePath, args );
	};

	const parent = manifest.theme.parent;
	if ( parent ) {
		const parentZip = paths.themes[ parent.stylesheet ];
		if ( parentZip ) {
			await installZip( parentZip );
		} else {
			try {
				await installFromWordPress( parent.stylesheet, parent.version );
			} catch {
				warnings.push( `The parent theme ${ parent.name || parent.stylesheet } could not be installed.` );
			}
		}
	}

	const themeZip = paths.themes[ manifest.theme.stylesheet ];
	if ( themeZip ) {
		await installZip( themeZip );
	} else if ( manifest.theme.source?.type === 'wordpress.org' ) {
		try {
			await installFromWordPress( manifest.theme.stylesheet, manifest.theme.version );
		} catch {
			warnings.push(
				`The theme ${ manifest.theme.name || manifest.theme.stylesheet } has no source in the package. Ask the team for it.`
			);
			return;
		}
	} else {
		warnings.push(
			`The theme ${ manifest.theme.name || manifest.theme.stylesheet } has no source in the package. Ask the team for it.`
		);
		return;
	}

	try {
		await wp( sitePath, [ 'theme', 'activate', manifest.theme.stylesheet ] );
	} catch {
		warnings.push(
			`The theme ${ manifest.theme.name || manifest.theme.stylesheet } is installed but could not be activated.`
		);
	}
}

async function installPlugins(
	sitePath: string,
	manifest: JoinManifest,
	files: JoinPackageFiles,
	paths: { plugins: Record< string, string > },
	products: Awaited< ReturnType< typeof fetchLicenceProducts > >,
	licenceKey: string,
	productZips: string[],
	warnings: string[]
): Promise< void > {
	const bundled = new Set( files.plugins );
	const installed = new Set( ( await pluginList( sitePath ) ).map( ( plugin ) => plugin.name ) );
	const temporary: string[] = [];

	for ( const zip of productZips ) {
		try {
			await wp( sitePath, [ 'plugin', 'install', zip, '--force' ] );
		} catch {
			warnings.push( `The plugin package ${ path.basename( zip ) } could not be installed.` );
		}
	}

	if ( productZips.length > 0 ) {
		for ( const plugin of await pluginList( sitePath ) ) {
			installed.add( plugin.name );
		}
	}

	try {
		for ( const plugin of manifest.plugins ) {
			const directory = pluginDirectory( plugin.file );
			if ( ! directory || installed.has( directory ) ) {
				continue;
			}

			const pluginZip = paths.plugins[ directory ];
			if ( pluginZip ) {
				await wp( sitePath, [ 'plugin', 'install', pluginZip, '--force' ] );
				installed.add( directory );
				continue;
			}

			if ( plugin.source?.type === 'licensed' ) {
				const product = products[ plugin.file ];
				if ( ! licenceKey ) {
					warnings.push( `${ plugin.name || directory } needs your StaticScope key.` );
					continue;
				}
				if ( ! product ) {
					warnings.push( `${ plugin.name || directory } is not included with that StaticScope key.` );
					continue;
				}

				const destination = path.join( tmpdir(), `siterun-product-${ randomUUID() }.zip` );
				temporary.push( destination );
				await downloadLicenceProduct( product.download_url, destination );
				await wp( sitePath, [ 'plugin', 'install', destination, '--force' ] );
				installed.add( directory );
				continue;
			}

			if ( plugin.source?.type === 'wordpress.org' ) {
				const args = [ 'plugin', 'install', plugin.source.slug, '--force' ];
				if ( plugin.source.version && WORDPRESS_VERSION.test( plugin.source.version ) ) {
					args.push( `--version=${ plugin.source.version }` );
				}
				try {
					await wp( sitePath, args );
					installed.add( directory );
				} catch {
					warnings.push( `${ plugin.name || directory } could not be installed from WordPress.org.` );
				}
				continue;
			}

			if ( ! bundled.has( directory ) ) {
				warnings.push(
					`${ plugin.name || directory } has no source in the package. Ask the team for it.`
				);
			}
		}
	} finally {
		await Promise.all( temporary.map( ( file ) => fs.rm( file, { force: true } ) ) );
	}

	for ( const plugin of manifest.plugins ) {
		const directory = pluginDirectory( plugin.file );
		if ( ! installed.has( directory ) ) {
			continue;
		}
		try {
			await wp( sitePath, [ 'plugin', 'activate', plugin.file ] );
		} catch {
			warnings.push( `${ plugin.name || directory } is installed but could not be activated.` );
		}
	}
}

async function storeLicenceKey( sitePath: string, key: string ): Promise< void > {
	await wp(
		sitePath,
		[
			'eval',
			'update_option( "staticscope_license_key", (string) getenv( "SITERUN_LICENSE_KEY" ) );'
		],
		{ SITERUN_LICENSE_KEY: key }
	);
}

async function connectSync(
	sitePath: string,
	manifest: JoinManifest,
	token: string,
	warnings: string[]
): Promise< { connected: boolean; synced: boolean } > {
	const repo = manifest.content?.repo;
	if ( ! repo ) {
		return { connected: false, synced: false };
	}

	const plugins = await pluginList( sitePath );
	const sync = plugins.find( ( plugin ) => plugin.name === SYNC_PLUGIN_DIR );

	if ( ! sync ) {
		warnings.push( 'StaticScope Content Sync is not installed, so content cannot sync yet.' );
		return { connected: false, synced: false };
	}

	if ( sync.status !== 'active' ) {
		try {
			await wp( sitePath, [ 'plugin', 'activate', 'staticscope-addon-sync/staticscope-addon-sync.php' ] );
		} catch {
			warnings.push( 'StaticScope Content Sync could not be activated, so content cannot sync yet.' );
			return { connected: false, synced: false };
		}
	}

	if ( ! token ) {
		warnings.push( 'Add a Git token in StaticScope → Sync to bring the content down.' );
		return { connected: false, synced: false };
	}

	// The token goes through the environment, not the argument list.
	await wp(
		sitePath,
		[
			'staticscope',
			'sync',
			'connect',
			`--url=${ repo }`,
			`--branch=${ manifest.content?.branch || 'main' }`,
			'--auto'
		],
		{ STATICSCOPE_SYNC_TOKEN: token }
	);

	try {
		await wp( sitePath, [ 'staticscope', 'sync', 'now' ] );
		return { connected: true, synced: true };
	} catch ( error ) {
		warnings.push(
			`Content sync is connected but the first sync did not finish: ${
				error instanceof Error ? error.message : 'try again from StaticScope.'
			}`
		);
		return { connected: true, synced: false };
	}
}

export async function joinSite( params: JoinSiteParams, sink?: Sink ): Promise< JoinSiteResult > {
	const name = validateSiteName( params.name );
	const licenceKey = params.licenceKey ? normalizeLicenceKey( params.licenceKey ) : '';
	const productZips: string[] = [];

	for ( const zip of params.productZips ?? [] ) {
		if (
			typeof zip !== 'string' ||
			zip.length > 4096 ||
			! path.isAbsolute( zip ) ||
			path.normalize( zip ) !== zip ||
			! zip.toLowerCase().endsWith( '.zip' )
		) {
			continue;
		}
		try {
			if ( ( await fs.stat( zip ) ).isFile() ) {
				productZips.push( zip );
			}
		} catch {
			// A zip that is gone is skipped; the join report names what is missing.
		}
	}

	// Fail on a bad key before a site exists, rather than after.
	const products = licenceKey ? await fetchLicenceProducts( licenceKey, '' ) : {};

	const pkg = await openJoinPackage( params.packagePath );

	try {
		const manifest = pkg.manifest;
		const warnings: string[] = [];

		if ( ! isStylesheet( manifest.theme.stylesheet ) ) {
			throw new JoinDataError( 'The theme name in this package is not valid.' );
		}
		for ( const plugin of manifest.plugins ) {
			if ( ! isPluginFile( plugin.file ) ) {
				throw new JoinDataError( 'A plugin name in this package is not valid.' );
			}
		}

		const source: SiteSource = pkg.paths.starter
			? { kind: 'backup', backupPath: pkg.paths.starter }
			: { kind: 'blank' };

		const site = await createSite(
			{
				name,
				path: params.path,
				wpVersion: pickWordPressVersion( manifest.wordpress ),
				phpVersion: pickPhpVersion( manifest.php ),
				source,
				customDomain: null,
				enableHttps: false,
				adminEmail: null,
				adminUsername: null,
				adminPassword: null
			},
			sink
		);

		const report = step( site.id, sink );

		if ( manifest.php && pickPhpVersion( manifest.php ) !== manifest.php.split( '.' ).slice( 0, 2 ).join( '.' ) ) {
			warnings.push(
				`The team uses PHP ${ manifest.php }; this site uses ${ pickPhpVersion( manifest.php ) } because that is what siterun bundles.`
			);
		}

		const siteId = site.id;

		report( 'Installing the theme' );
		await installTheme( site.path, manifest, pkg.paths, warnings );

		report( 'Installing plugins' );
		await installPlugins(
			site.path,
			manifest,
			pkg.files,
			pkg.paths,
			products,
			licenceKey,
			productZips,
			warnings
		);

		const installed = new Set( ( await pluginList( site.path ) ).map( ( plugin ) => plugin.name ) );
		const coreInstalled = installed.has( 'staticscope' );

		if ( licenceKey && coreInstalled ) {
			try {
				await storeLicenceKey( site.path, licenceKey );
			} catch {
				warnings.push( 'The StaticScope key was not saved, so updates will need it again.' );
			}
		} else if ( licenceKey && ! coreInstalled ) {
			warnings.push( 'The StaticScope key was not saved because StaticScope is not installed.' );
		} else if ( ! coreInstalled && manifest.plugins.some( ( plugin ) => plugin.file === CORE_PLUGIN_FILE ) ) {
			warnings.push( 'StaticScope is not installed. Join again with your key, or add the plugin zips.' );
		}

		if ( manifest.permalinks ) {
			try {
				await wp( site.path, [ 'rewrite', 'structure', manifest.permalinks, '--hard' ] );
			} catch {
				warnings.push( 'The permalink structure could not be applied.' );
			}
		}

		report( 'Connecting content sync' );
		const sync = await connectSync( site.path, manifest, params.gitToken ?? '', warnings );

		report( 'The site is ready', true );

		return {
			site: await findSite( siteId ),
			warnings: [ ...new Set( warnings ) ].slice( 0, 12 ),
			connected: sync.connected,
			synced: sync.synced
		};
	} finally {
		await closeJoinPackage( pkg );
	}
}
