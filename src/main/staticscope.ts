/**
 * What StaticScope and Content Sync are doing on a site, for the sharing card
 * and the share dialog. A site that has never installed StaticScope simply
 * reports both plugins as absent.
 */

import type { StaticScopeStatus } from '@shared/types';
import { openExternalUrl } from './security';
import { findSite } from './sites';
import { pluginList, wp } from './wp-cli';

interface SyncResponse {
	configured?: unknown;
	repository?: {
		url?: unknown;
		branch?: unknown;
	};
	status?: {
		changes?: unknown;
		conflicts?: unknown;
		last_synced?: unknown;
	};
	error?: unknown;
}

function parseObject( raw: string ): SyncResponse | null {
	const start = raw.indexOf( '{' );
	if ( start < 0 ) {
		return null;
	}

	try {
		const value = JSON.parse( raw.slice( start ) ) as unknown;
		return typeof value === 'object' && value !== null ? ( value as SyncResponse ) : null;
	} catch {
		return null;
	}
}

function text( value: unknown ): string | null {
	return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function count( value: unknown ): number {
	return typeof value === 'number' && Number.isFinite( value ) ? value : 0;
}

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
		const response = parseObject( await wp( site.path, [ 'staticscope', 'sync', 'status' ] ) );
		if ( ! response ) {
			return { ...status, error: 'StaticScope did not return a status.' };
		}

		return {
			...status,
			configured: response.configured === true,
			repository: text( response.repository?.url ),
			branch: text( response.repository?.branch ),
			changes: count( response.status?.changes ),
			conflicts: count( response.status?.conflicts ),
			lastSynced: text( response.status?.last_synced ),
			error: text( response.error )
		};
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
