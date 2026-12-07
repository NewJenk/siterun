import path from 'path';
import { readConfig, updateConfig } from '@siterun/common/lib/config/store';
import { arePathsEqual, isWordPressDirectory } from '@siterun/common/lib/fs-utils';
import { __ } from '@wordpress/i18n';
import { LoggerError } from 'cli/logger';
import type { ConfigSite } from '@siterun/common/lib/config/schema';

export async function getSiteByFolder( siteFolder: string ): Promise< ConfigSite > {
	const config = await readConfig();
	const site = config.sites.find( ( site ) => arePathsEqual( site.path, siteFolder ) );

	if ( ! site ) {
		if ( isWordPressDirectory( siteFolder ) ) {
			throw new LoggerError(
				__( 'The specified directory is not a siterun site. Add it in the app first.' )
			);
		}

		throw new LoggerError( __( 'The specified directory is not a siterun site.' ) );
	}

	return site;
}

// Like WP-CLI, finds the site from any directory inside it, not only its root.
export async function getSiteContainingFolder( folder: string ): Promise< ConfigSite > {
	const config = await readConfig();
	for ( let directory = path.resolve( folder ); ; directory = path.dirname( directory ) ) {
		const site = config.sites.find( ( candidate ) => arePathsEqual( candidate.path, directory ) );
		if ( site ) {
			return site;
		}
		if ( path.dirname( directory ) === directory ) {
			return getSiteByFolder( folder );
		}
	}
}

export async function findSiteByFolder( siteFolder: string ): Promise< ConfigSite | undefined > {
	const config = await readConfig();
	return config.sites.find( ( site ) => arePathsEqual( site.path, siteFolder ) );
}

export async function findSiteById( siteId: string ): Promise< ConfigSite | undefined > {
	const config = await readConfig();
	return config.sites.find( ( site ) => site.id === siteId );
}

export function getSiteUrl( site: ConfigSite ): string {
	if ( site.url ) {
		return site.url;
	}

	if ( site.customDomain ) {
		const protocol = site.enableHttps ? 'https' : 'http';
		return `${ protocol }://${ site.customDomain }`;
	}

	// Set by `siterun serve` when the sites are reached at public addresses, such as on a cloud
	// machine, where `{id}` names the site.
	const template = process.env.SITERUN_SITE_URL_TEMPLATE;
	if ( template ) {
		return template.replace( '{id}', site.id );
	}

	return `http://localhost:${ site.port }`;
}

export async function updateSiteLatestCliPid( siteId: string, pid: number ): Promise< void > {
	return updateConfig( ( config ) => {
		const site = config.sites.find( ( s ) => s.id === siteId );

		if ( ! site ) {
			throw new LoggerError( __( 'Site not found' ) );
		}

		site.latestCliPid = pid;
	} );
}

export async function clearSiteLatestCliPid( siteId: string ): Promise< void > {
	return updateConfig( ( config ) => {
		const site = config.sites.find( ( s ) => s.id === siteId );

		if ( ! site ) {
			throw new LoggerError( __( 'Site not found' ) );
		}

		delete site.latestCliPid;
	} );
}

/** Move a local site to a different port, including a stored localhost URL. */
export async function updateSitePort( siteId: string, port: number ): Promise< ConfigSite > {
	return updateConfig( ( config ) => {
		const site = config.sites.find( ( candidate ) => candidate.id === siteId );
		if ( ! site ) {
			throw new LoggerError( __( 'That site is no longer in the library.' ) );
		}
		site.port = port;
		if ( site.url ) {
			try {
				const url = new URL( site.url );
				if ( [ 'localhost', '127.0.0.1', '::1', '[::1]' ].includes( url.hostname ) ) {
					url.port = String( port );
					site.url = url.toString();
				}
			} catch {
				// A stored URL that is not a URL is left alone; it is not ours to rewrite.
			}
		}
		return site;
	} );
}

export async function updateSitePhpVersion( siteId: string, phpVersion: string ): Promise< void > {
	return updateConfig( ( config ) => {
		const site = config.sites.find( ( s ) => s.id === siteId );

		if ( ! site ) {
			throw new LoggerError( __( 'Site not found' ) );
		}

		site.phpVersion = phpVersion;
	} );
}

export async function removeSiteFromConfig( siteId: string ): Promise< void > {
	return updateConfig( ( config ) => {
		config.sites = config.sites.filter( ( s ) => s.id !== siteId );
	} );
}
