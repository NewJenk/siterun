/**
 * Join a StaticScope site: create a local WordPress, install StaticScope and
 * the add-ons that need a licence, then hand the invitation to StaticScope's
 * own join command to install the theme, plugins and content connection.
 */

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	JoinDataError,
	isPluginFile,
	isStylesheet,
	type LicenceProducts
} from '@shared/join-schema';
import {
	buildPlan,
	phpShortVersion,
	pickPhpVersion,
	pickWordPressVersion,
	pluginDirectory
} from '@shared/join-plan';
import type {
	JoinManifest,
	JoinPackageFiles,
	JoinPreview,
	JoinSiteParams,
	JoinSiteResult,
	OperationProgress
} from '@shared/types';
import { parsePluginJoinResult } from './join-result';
import { readJoinPackageManifest } from './join-package';
import {
	downloadLicenceProduct,
	fetchLicenceProducts,
	normalizeLicenceKey
} from './licence';
import { createSite, findSite, validateSiteName } from './sites';
import { pluginList, wp } from './wp-cli';

const CORE_PLUGIN_DIR = 'staticscope';
const CORE_PLUGIN_FILE = 'staticscope/staticscope.php';
const SYNC_PLUGIN_DIR = 'staticscope-addon-sync';
const SYNC_PLUGIN_FILE = 'staticscope-addon-sync/staticscope-addon-sync.php';

type Sink = ( progress: OperationProgress ) => void;

function step( siteId: string, sink?: Sink ) {
	const id = randomUUID();
	const emit = ( status: OperationProgress[ 'status' ], message: string, done: boolean ) => {
		sink?.( {
			id,
			siteId,
			label: 'Joining the site',
			message,
			status,
			done
		} );
	};

	return {
		update: ( message: string ) => emit( 'progress', message, false ),
		done: ( message: string ) => emit( 'success', message, true ),
		fail: ( message: string ) => emit( 'error', message, true )
	};
}

export async function inspectJoinPackage( packagePath: string ): Promise< JoinPreview > {
	const summary = await readJoinPackageManifest( packagePath );

	return {
		...summary,
		plan: buildPlan( summary.manifest, summary.files ),
		needsToken: Boolean( summary.manifest.content?.repo ) && ! summary.files.access
	};
}

async function selectProductZips( values: string[] | undefined ): Promise< string[] > {
	const selected: string[] = [];

	for ( const zip of values ?? [] ) {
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
				selected.push( zip );
			}
		} catch {
			// A zip that is gone is skipped; the join report names what is missing.
		}
	}

	return selected;
}

async function installProductZips(
	sitePath: string,
	productZips: string[],
	warnings: string[]
): Promise< void > {
	for ( const zip of productZips ) {
		try {
			await wp( sitePath, [ 'plugin', 'install', zip, '--force' ] );
		} catch {
			warnings.push( `The plugin package ${ path.basename( zip ) } could not be installed.` );
		}
	}
}

async function installLicensedPlugins(
	sitePath: string,
	manifest: JoinManifest,
	files: JoinPackageFiles,
	products: LicenceProducts,
	licenceKey: string,
	warnings: string[]
): Promise< void > {
	const installed = new Set( ( await pluginList( sitePath ) ).map( ( plugin ) => plugin.name ) );
	const temporary: string[] = [];

	try {
		for ( const plugin of manifest.plugins ) {
			const directory = pluginDirectory( plugin.file );
			if ( ! directory || installed.has( directory ) || files.plugins.includes( directory ) ) {
				continue;
			}
			if ( plugin.source?.type !== 'licensed' ) {
				continue;
			}

			const name = plugin.name || directory;
			if ( ! licenceKey ) {
				warnings.push( `${ name } needs your StaticScope key or a plugin package.` );
				continue;
			}

			const product = products[ plugin.file ];
			if ( ! product ) {
				warnings.push( `${ name } is not included with that StaticScope key.` );
				continue;
			}

			const destination = path.join( tmpdir(), `siterun-product-${ randomUUID() }.zip` );
			temporary.push( destination );

			try {
				await downloadLicenceProduct( product.download_url, destination );
				await wp( sitePath, [ 'plugin', 'install', destination, '--force' ] );
				installed.add( directory );
			} catch {
				warnings.push( `${ name } could not be installed with that StaticScope key.` );
			}
		}
	} finally {
		await Promise.all( temporary.map( ( file ) => fs.rm( file, { force: true } ).catch( () => undefined ) ) );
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

/**
 * StaticScope's join command has to load before WordPress can run it.
 */
async function startStaticScope(
	sitePath: string,
	licenceKey: string,
	warnings: string[]
): Promise< void > {
	const installed = new Set( ( await pluginList( sitePath ) ).map( ( plugin ) => plugin.name ) );

	if ( ! installed.has( CORE_PLUGIN_DIR ) || ! installed.has( SYNC_PLUGIN_DIR ) ) {
		throw new JoinDataError(
			'StaticScope and Content Sync need to be installed before the site can join. Add your StaticScope key or both plugin packages, then try again.'
		);
	}

	for ( const file of [ CORE_PLUGIN_FILE, SYNC_PLUGIN_FILE ] ) {
		try {
			await wp( sitePath, [ 'plugin', 'activate', file ] );
		} catch ( error ) {
			throw new JoinDataError(
				`StaticScope could not be started: ${
					error instanceof Error ? error.message : 'the plugin did not activate.'
				}`
			);
		}
	}

	if ( licenceKey ) {
		try {
			await storeLicenceKey( sitePath, licenceKey );
		} catch {
			warnings.push( 'The StaticScope key was not saved, so updates will need it again.' );
		}
	}
}

async function applyPermalinks( sitePath: string, manifest: JoinManifest, warnings: string[] ): Promise< void > {
	if ( ! manifest.permalinks ) {
		return;
	}
	try {
		await wp( sitePath, [ 'rewrite', 'structure', manifest.permalinks, '--hard' ] );
	} catch {
		warnings.push( 'The permalink structure could not be applied.' );
	}
}

async function assertFolderIsFree( target: string ): Promise< void > {
	try {
		const stat = await fs.stat( target );
		if ( ! stat.isDirectory() || ( await fs.readdir( target ) ).length > 0 ) {
			throw new JoinDataError(
				'A folder already exists at that location. Choose a different site name, or move the old folder away first.'
			);
		}
	} catch ( error ) {
		if ( error instanceof JoinDataError ) {
			throw error;
		}
		// Nothing at the path: the site can be created there.
	}
}

export async function joinSite( params: JoinSiteParams, sink?: Sink ): Promise< JoinSiteResult > {
	const name = validateSiteName( params.name );
	const licenceKey = params.licenceKey ? normalizeLicenceKey( params.licenceKey ) : '';
	const productZips = await selectProductZips( params.productZips );

	if ( ! licenceKey && productZips.length === 0 ) {
		throw new JoinDataError(
			'Add your StaticScope key or the plugin packages so siterun can install StaticScope before joining.'
		);
	}

	await assertFolderIsFree( params.path );

	const summary = await readJoinPackageManifest( params.packagePath );
	const manifest = summary.manifest;

	if ( ! isStylesheet( manifest.theme.stylesheet ) ) {
		throw new JoinDataError( 'The theme name in this package is not valid.' );
	}
	for ( const plugin of manifest.plugins ) {
		if ( ! isPluginFile( plugin.file ) ) {
			throw new JoinDataError( 'A plugin name in this package is not valid.' );
		}
	}

	// Fail on a bad key before a site exists, rather than after.
	const products = licenceKey ? await fetchLicenceProducts( licenceKey, '' ) : {};

	const site = await createSite(
		{
			name,
			path: params.path,
			wpVersion: pickWordPressVersion( manifest.wordpress ),
			phpVersion: pickPhpVersion( manifest.php ),
			source: { kind: 'blank' },
			customDomain: null,
			enableHttps: false,
			adminEmail: null,
			adminUsername: null,
			adminPassword: null
		},
		sink
	);

	const report = step( site.id, sink );

	try {
		const warnings: string[] = [];

		if ( manifest.php && pickPhpVersion( manifest.php ) !== phpShortVersion( manifest.php ) ) {
			warnings.push(
				`The team uses PHP ${ manifest.php }; this site uses ${ pickPhpVersion( manifest.php ) } because that is what siterun bundles.`
			);
		}

		report.update( 'Installing StaticScope' );
		await installProductZips( site.path, productZips, warnings );
		await installLicensedPlugins( site.path, manifest, summary.files, products, licenceKey, warnings );
		await startStaticScope( site.path, licenceKey, warnings );
		await applyPermalinks( site.path, manifest, warnings );

		report.update( 'Joining the site' );
		const args = [ 'staticscope', 'sync', 'join', params.packagePath ];
		const token = params.gitToken?.trim() || '';
		if ( token ) {
			args.push( `--token=${ token }` );
		}
		const joined = parsePluginJoinResult( await wp( site.path, args ) );
		warnings.push( ...joined.warnings );

		const installed = new Set( ( await pluginList( site.path ) ).map( ( plugin ) => plugin.name ) );
		report.done( 'The site is ready' );

		return {
			site: await findSite( site.id ),
			warnings: [ ...new Set( warnings ) ].slice( 0, 12 ),
			content: Boolean( manifest.content?.repo ),
			staticscope: installed.has( CORE_PLUGIN_DIR ),
			sync: installed.has( SYNC_PLUGIN_DIR ),
			connected: joined.connected,
			synced: joined.synced
		};
	} catch ( error ) {
		const message = error instanceof Error ? error.message : String( error );
		report.fail( message );
		throw new JoinDataError(
			`${ site.name } was created, but the rest of the setup stopped: ${ message } You can open it from the list, or change the name and try again.`
		);
	}
}
