/**
 * Read the JSON `wp staticscope sync status` prints, with the values the site
 * card and share dialog need.
 */

import type { StaticScopeStatus } from './types';

export type SyncStatusFields = Pick<
	StaticScopeStatus,
	'configured' | 'repository' | 'branch' | 'changes' | 'conflicts' | 'lastSynced' | 'error'
>;

interface SyncStatusResponse {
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

function text( value: unknown ): string | null {
	return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function count( value: unknown ): number {
	return typeof value === 'number' && Number.isFinite( value ) ? value : 0;
}

/** The engine reports Unix seconds; zero means this site has not synced yet. */
function timestamp( value: unknown ): string | null {
	if ( typeof value === 'number' && Number.isFinite( value ) && value > 0 ) {
		return new Date( value * 1000 ).toISOString();
	}
	if ( typeof value === 'string' && /^\d+$/.test( value ) ) {
		const seconds = Number( value );
		return seconds > 0 ? new Date( seconds * 1000 ).toISOString() : null;
	}
	return null;
}

export function parseSyncStatus( raw: string ): SyncStatusFields | null {
	const start = raw.indexOf( '{' );
	if ( start < 0 ) {
		return null;
	}

	let value: unknown;
	try {
		value = JSON.parse( raw.slice( start ) );
	} catch {
		return null;
	}

	if ( typeof value !== 'object' || value === null || Array.isArray( value ) ) {
		return null;
	}

	const response = value as SyncStatusResponse;

	return {
		configured: response.configured === true,
		repository: text( response.repository?.url ),
		branch: text( response.repository?.branch ),
		changes: count( response.status?.changes ),
		conflicts: count( response.status?.conflicts ),
		lastSynced: timestamp( response.status?.last_synced ),
		error: text( response.error )
	};
}
