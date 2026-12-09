/**
 * The WP-CLI calls siterun makes directly, with the error text a person can
 * read. Kept in one place so every surface treats a failed command the same.
 */

import { CliError, runCli } from './cli';

export interface InstalledPlugin {
	name: string;
	status: string;
}

/** A WP-CLI command that did not finish. The message is safe to show. */
export class WpCliError extends Error {
	constructor( message: string ) {
		super( message );
		this.name = 'WpCliError';
	}
}

export async function wp(
	sitePath: string,
	args: string[],
	env?: Record< string, string >
): Promise< string > {
	try {
		return await runCli< string >( [ 'wp', '--path', sitePath, ...args ], {
			timeoutMs: 5 * 60 * 1000,
			textResult: true,
			env
		} );
	} catch ( error ) {
		if ( error instanceof CliError ) {
			const message = ( error.stderr || error.message ).replace( /^Error:\s*/, '' ).trim();
			throw new WpCliError( message || 'WP-CLI could not finish that step.' );
		}
		throw error;
	}
}

export async function pluginList( sitePath: string ): Promise< InstalledPlugin[] > {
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
}
