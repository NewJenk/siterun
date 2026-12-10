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
import {
	buildPlan,
	isWordPressVersion,
	phpShortVersion,
	pickPhpVersion,
	pickWordPressVersion,
	pluginDirectory
} from '@shared/join-plan';
import type {
	JoinManifest,
	JoinPackageFiles,
	JoinPackageSummary,
	JoinPreview,
	JoinSiteParams,
	JoinSiteResult,
	OperationProgress,
	SiteSource
} from '@shared/types';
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
import { pluginList, wp } from './wp-cli';

const SYNC_PLUGIN_DIR = 'staticscope-addon-sync';
const CORE_PLUGIN_FILE = 'staticscope/staticscope.php';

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
	const summary: JoinPackageSummary = await readJoinPackageManifest( packagePath );

	return {
		...summary,
		plan: buildPlan( summary.manifest, summary.files ),
		needsToken: Boolean( summary.manifest.content?.repo ) && ! summary.files.access
	};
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
		if ( version && isWordPressVersion( version ) ) {
			args.push( `--version=${ version }` );
		}
		await wp( sitePath, args );
	};

	const parent = manifest.theme.parent;
	if ( parent ) {
		const parentZip = paths.themes[ parent.stylesheet ];
		if ( parentZip ) {
			try {
				await installZip( parentZip );
			} catch {
				warnings.push(
					`The parent theme ${ parent.name || parent.stylesheet } could not be installed from the package.`
				);
			}
		} else if ( parent.source?.type === 'wordpress.org' ) {
			try {
				await installFromWordPress( parent.stylesheet, parent.version );
			} catch {
				warnings.push( `The parent theme ${ parent.name || parent.stylesheet } could not be installed.` );
			}
		}
	}

	const themeZip = paths.themes[ manifest.theme.stylesheet ];
	if ( themeZip ) {
		try {
			await installZip( themeZip );
		} catch {
			warnings.push(
				`The theme ${ manifest.theme.name || manifest.theme.stylesheet } could not be installed from the package. Ask the team for a new copy.`
			);
			return;
		}
	} else if ( manifest.theme.source?.type === 'wordpress.org' ) {
		try {
			await installFromWordPress( manifest.theme.stylesheet, manifest.theme.version );
		} catch {
			warnings.push(
				`The theme ${ manifest.theme.name || manifest.theme.stylesheet } is not in the package. Ask the team for it.`
			);
			return;
		}
	} else {
		warnings.push(
			`The theme ${ manifest.theme.name || manifest.theme.stylesheet } is not in the package. Ask the team for it.`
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
				if ( plugin.source.version && isWordPressVersion( plugin.source.version ) ) {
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
					`${ plugin.name || directory } has no usable copy in the package. Ask the team for it.`
				);
			}
		}
	} finally {
		await Promise.all( temporary.map( ( file ) => fs.rm( file, { force: true } ) ) );
	}

	const activationOrder = [ ...manifest.plugins ].sort(
		( left, right ) => activationRank( left.file ) - activationRank( right.file )
	);

	for ( const plugin of activationOrder ) {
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

/**
 * StaticScope has to be on before its add-ons, or they load without it.
 * @param file
 */
function activationRank( file: string ): number {
	if ( file === CORE_PLUGIN_FILE ) {
		return 0;
	}
	if ( file.startsWith( 'staticscope-addon-' ) ) {
		return 1;
	}
	return 2;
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
	username: string,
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
	try {
		const args = [
			'staticscope',
			'sync',
			'connect',
			`--repository=${ repo }`,
			`--branch=${ manifest.content?.branch || 'main' }`,
			'--auto'
		];

		if ( username !== '' ) {
			args.push( `--username=${ username }` );
		}

		await wp( sitePath, args, { STATICSCOPE_SYNC_TOKEN: token } );
	} catch ( error ) {
		warnings.push(
			`Content sync could not connect: ${
				error instanceof Error ? error.message : 'the repository refused the token.'
			} Check the token in StaticScope → Sync.`
		);
		return { connected: false, synced: false };
	}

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

	await assertFolderIsFree( params.path );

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

		try {
			if ( manifest.php && pickPhpVersion( manifest.php ) !== phpShortVersion( manifest.php ) ) {
				warnings.push(
					`The team uses PHP ${ manifest.php }; this site uses ${ pickPhpVersion( manifest.php ) } because that is what siterun bundles.`
				);
			}

			report.update( 'Installing the theme' );
			await installTheme( site.path, manifest, pkg.paths, warnings );

			report.update( 'Installing plugins' );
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
			} else if (
				! coreInstalled &&
				manifest.plugins.some( ( plugin ) => plugin.file === CORE_PLUGIN_FILE )
			) {
				warnings.push( 'StaticScope is not installed. Join again with your key, or add the plugin zips.' );
			}

			if ( manifest.permalinks ) {
				try {
					await wp( site.path, [ 'rewrite', 'structure', manifest.permalinks, '--hard' ] );
				} catch {
					warnings.push( 'The permalink structure could not be applied.' );
				}
			}

			report.update( 'Connecting content sync' );
			const token = params.gitToken?.trim() || pkg.access?.token || '';
			const sync = await connectSync(
				site.path,
				manifest,
				token,
				pkg.access?.username ?? '',
				warnings
			);

			report.done( 'The site is ready' );

			return {
				site: await findSite( site.id ),
				warnings: [ ...new Set( warnings ) ].slice( 0, 12 ),
				content: Boolean( manifest.content?.repo ),
				staticscope: coreInstalled,
				sync: installed.has( SYNC_PLUGIN_DIR ),
				connected: sync.connected,
				synced: sync.synced
			};
		} catch ( error ) {
			const message = error instanceof Error ? error.message : String( error );
			report.fail( message );
			throw new JoinDataError(
				`${ site.name } was created, but the rest of the setup stopped: ${ message } You can open it from the list, or change the name and try again.`
			);
		}
	} finally {
		await closeJoinPackage( pkg );
	}
}
