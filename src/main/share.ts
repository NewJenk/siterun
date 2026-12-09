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
 * answers no, so a network blip puts custom code in the package rather than
 * leaving it out.
 */
async function publishedOnWordPressOrg( kind: 'plugin' | 'theme', slug: string ): Promise< boolean > {
	const url = new URL( WORDPRESS_API[ kind ] );
	url.searchParams.set( 'action', `${ kind }_information` );
	url.searchParams.set( 'request[slug]', slug );

	try {
		const response = await fetch( url, { signal: AbortSignal.timeout( 6000 ) } );
		// Only a clear 404 says WordPress.org does not publish it. Any other
		// failure means carry the code, so a bad response cannot leave it out.
		return response.ok;
	} catch {
		return false;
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

		reporter.onProgress( {
			action: 'code',
			status: 'inprogress',
			message: 'Checking which code WordPress.org already publishes'
		} );

		const stylesheets = [
			manifest.theme.stylesheet,
			manifest.theme.parent?.stylesheet ?? ''
		].filter( ( stylesheet, index, all ) => isStylesheet( stylesheet ) && all.indexOf( stylesheet ) === index );

		const themeChecks = await Promise.all(
			stylesheets.map( async ( stylesheet ) => ( {
				stylesheet,
				published: await publishedOnWordPressOrg( 'theme', stylesheet )
			} ) )
		);

		for ( const check of themeChecks ) {
			if ( check.published ) {
				continue;
			}
			const folder = path.join( site.path, 'wp-content', 'themes', check.stylesheet );
			if ( await directoryExists( folder ) ) {
				themes.push( { stylesheet: check.stylesheet, directory: folder } );
			}
		}

		const pluginNames = manifest.plugins
			.filter( ( plugin ) => plugin.source?.type !== 'licensed' )
			.map( ( plugin ) => plugin.file.split( '/' )[ 0 ] ?? '' )
			.filter( ( name, index, all ) => isStylesheet( name ) && all.indexOf( name ) === index );

		const pluginChecks = await Promise.all(
			pluginNames.map( async ( name ) => ( {
				name,
				published: await publishedOnWordPressOrg( 'plugin', name )
			} ) )
		);

		for ( const check of pluginChecks ) {
			if ( check.published ) {
				continue;
			}
			const folder = path.join( site.path, 'wp-content', 'plugins', check.name );
			if ( await directoryExists( folder ) ) {
				plugins.push( { directory: folder, name: check.name } );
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
				timeoutMs: 10 * 60 * 1000,
				onProgress: reporter.onProgress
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
		reporter.onProgress( {
			action: null,
			status: 'fail',
			message: error instanceof Error ? error.message : 'The package could not be written.'
		} );
		throw error;
	} finally {
		await fs.rm( directory, { recursive: true, force: true } ).catch( () => undefined );
	}
}
