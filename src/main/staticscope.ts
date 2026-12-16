/**
 * What StaticScope and Content Sync are doing on a site, for the sharing card
 * and the share dialog. A site that has never installed StaticScope simply
 * reports both plugins as absent.
 */

import { parseSyncStatus } from '@shared/staticscope-status';
import type { StaticScopeStatus } from '@shared/types';
import { openExternalUrl } from './security';
import { findSite } from './sites';
import { pluginList, wp } from './wp-cli';

export async function staticscopeStatus( siteId: string ): Promise< StaticScopeStatus > {
	const site = await findSite( siteId );
	const plugins = await pluginList( site.path );
	const core = plugins.find( ( plugin ) => plugin.name === 'staticscope' );
	const sync = plugins.find( ( plugin ) => plugin.name === 'staticscope-addon-sync' );

	const status: StaticScopeStatus = {
		installed: Boolean( core ),
		active: core?.status === 'active',
		syncInstalled: Boolean( sync ),
		syncActive: sync?.status === 'active',
		configured: false,
		repository: null,
		branch: null,
		changes: 0,
		conflicts: 0,
		lastSynced: null,
		error: null
	};

	if ( ! status.syncActive ) {
		return status;
	}

	try {
		const response = parseSyncStatus( await wp( site.path, [ 'staticscope', 'sync', 'status' ] ) );
		if ( ! response ) {
			return { ...status, error: 'StaticScope did not return a status.' };
		}

		return { ...status, ...response };
	} catch ( error ) {
		return {
			...status,
			error: error instanceof Error ? error.message : 'StaticScope did not answer.'
		};
	}
}

/** Open the Content Sync screen, where a repository and token are set up. */
export async function openStaticScope( siteId: string ): Promise< void > {
	const site = await findSite( siteId );
	const url = new URL( '/wp-admin/admin.php', site.url );
	url.searchParams.set( 'page', 'staticscope-sync' );
	await openExternalUrl( url.toString() );
}
