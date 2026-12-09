/**
 * Build the one file a teammate opens to join: the manifest, the code that is
 * not on WordPress.org, and optionally a database starter.
 *
 * The database is shared only when asked for, because it carries the site's
 * users and settings as well as its content. Its `staticscope_` options are
 * removed first, so the licence key and the Git token do not travel.
 */

import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { JoinDataError, isStylesheet, parseManifest } from '@shared/join-schema';
import type {
	JoinManifest,
	OperationProgress,
	ShareSiteParams
} from '@shared/types';
import { runCli } from './cli';
import {
	scrubStarterBackup,
	writeJoinPackage,
	type PackageParts
} from './join-package';
import { findSite, progressReporter } from './sites';

type Sink = ( progress: OperationProgress ) => void;

const WORDPRESS_API: Record< 'plugin' | 'theme', string > = {
	plugin: 'https://api.wordpress.org/plugins/info/1.2/',
	theme: 'https://api.wordpress.org/themes/info/1.2/'
};

/**
 * Whether WordPress.org already publishes this slug. An unreachable API
 * answers yes, so a network blip cannot leave custom code out of the package.
 */
async function publishedOnWordPressOrg( kind: 'plugin' | 'theme', slug: string ): Promise< boolean > {
	const url = new URL( WORDPRESS_API[ kind ] );
	url.searchParams.set( 'action', `${ kind }_information` );
	url.searchParams.set( 'request[slug]', slug );

	try {
		const response = await fetch( url, { signal: AbortSignal.timeout( 6000 ) } );
		if ( response.status === 404 ) {
			return false;
		}
		return true;
	} catch {
		return true;
	}
}

async function readManifest( sitePath: string, directory: string ): Promise< JoinManifest > {
	const file = path.join( directory, 'staticscope.json' );

	try {
		await runCli( [
			'wp',
			'--path',
			sitePath,
			'staticscope',
			'sync',
			'manifest',
			`--write=${ file }`
		] );
	} catch {
		throw new JoinDataError(
			'StaticScope is not ready on this site. Activate StaticScope and Content Sync, then try again.'
		);
	}

	let value: unknown;
	try {
		value = JSON.parse( await fs.readFile( file, 'utf8' ) );
	} catch {
		throw new JoinDataError(
			'StaticScope did not return a manifest. Check that StaticScope and Content Sync are active, then try again.'
		);
	}

	return parseManifest( value );
}

async function directoryExists( value: string ): Promise< boolean > {
	try {
		return ( await fs.stat( value ) ).isDirectory();
	} catch {
		return false;
	}
}

export async function shareSite( params: ShareSiteParams, sink?: Sink ): Promise< string > {
	const site = await findSite( params.siteId );
	const reporter = progressReporter( 'Packaging the site', site.id, sink );
	const directory = await fs.mkdtemp( path.join( tmpdir(), 'siterun-share-' ) );

	try {
		await fs.chmod( directory, 0o700 );

		reporter.onProgress( {
			action: 'manifest',
			status: 'inprogress',
			message: 'Reading what the site runs'
		} );

		const manifest = await readManifest( site.path, directory );
		const themes: PackageParts[ 'themes' ] = [];
		const plugins: PackageParts[ 'plugins' ] = [];

		const addTheme = async ( stylesheet: string ) => {
			if ( ! isStylesheet( stylesheet ) ) {
				return;
			}
			if ( await publishedOnWordPressOrg( 'theme', stylesheet ) ) {
				return;
			}
			const folder = path.join( site.path, 'wp-content', 'themes', stylesheet );
			if ( await directoryExists( folder ) ) {
				themes.push( { stylesheet, directory: folder } );
			}
		};

		await addTheme( manifest.theme.stylesheet );
		if ( manifest.theme.parent ) {
			await addTheme( manifest.theme.parent.stylesheet );
		}

		for ( const plugin of manifest.plugins ) {
			if ( plugin.source?.type === 'licensed' ) {
				continue;
			}
			const name = plugin.file.split( '/' )[ 0 ] ?? '';
			if ( ! isStylesheet( name ) ) {
				continue;
			}
			if ( await publishedOnWordPressOrg( 'plugin', name ) ) {
				continue;
			}
			const folder = path.join( site.path, 'wp-content', 'plugins', name );
			if ( await directoryExists( folder ) ) {
				plugins.push( { directory: folder, name } );
			}
		}

		let starterPath: string | null = null;

		if ( params.includeStarter ) {
			reporter.onProgress( {
				action: 'backup',
				status: 'inprogress',
				message: 'Preparing the starter site'
			} );

			const exportPath = path.join( directory, 'site-export.zip' );
			const scrubbedPath = path.join( directory, 'site-starter.zip' );

			await runCli( [ 'export', exportPath, '--path', site.path, '--mode', 'full' ], {
				timeoutMs: 10 * 60 * 1000
			} );
			await scrubStarterBackup( exportPath, scrubbedPath );
			await fs.rm( exportPath, { force: true } );
			starterPath = scrubbedPath;
		}

		reporter.onProgress( {
			action: 'package',
			status: 'inprogress',
			message: 'Writing the package'
		} );

		await writeJoinPackage( {
			manifestJson: JSON.stringify( manifest, null, 2 ),
			themes,
			plugins,
			starterPath,
			workDirectory: directory,
			destination: params.destination
		} );

		reporter.finish( 'The package is ready to share.' );
		return params.destination;
	} catch ( error ) {
		reporter.finish();
		throw error;
	} finally {
		await fs.rm( directory, { recursive: true, force: true } ).catch( () => undefined );
	}
}
