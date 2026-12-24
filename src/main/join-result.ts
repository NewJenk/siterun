/**
 * Read the JSON `wp staticscope sync join` prints after StaticScope installs
 * the theme and plugins and connects the content.
 */

import { JoinDataError } from '../shared/join-schema.ts';

export interface PluginJoinResult {
	installed: string[];
	warnings: string[];
	connected: boolean;
	synced: boolean;
}

function strings( value: unknown ): string[] {
	return Array.isArray( value )
		? value.filter( ( entry ): entry is string => typeof entry === 'string' && entry.trim() !== '' )
		: [];
}

export function parsePluginJoinResult( raw: string ): PluginJoinResult {
	const start = raw.indexOf( '{' );
	if ( start < 0 ) {
		throw new JoinDataError( 'StaticScope joined the site, but did not report what happened.' );
	}

	let value: unknown;
	try {
		value = JSON.parse( raw.slice( start ) );
	} catch {
		throw new JoinDataError( 'StaticScope joined the site, but did not report what happened.' );
	}

	if ( typeof value !== 'object' || value === null || Array.isArray( value ) ) {
		throw new JoinDataError( 'StaticScope joined the site, but did not report what happened.' );
	}

	const result = value as Record< string, unknown >;

	return {
		installed: strings( result.installed ),
		warnings: strings( result.warnings ),
		connected: result.connected === true,
		synced: result.synced === true
	};
}
