/**
 * Remove this site's own credentials from a database dump before the dump
 * travels in a join package.
 *
 * The content sync token and the StaticScope licence key live in `wp_options`,
 * and a starter backup is shared with other people. Dropping every
 * `staticscope_` option also gives the new site its own site id, so two copies
 * never claim to be the same site.
 */

import { JoinDataError } from '../shared/join-schema.ts';

const SECRET_OPTION_PREFIXES = [ 'staticscope_' ];

const OPTIONS_TABLE = /\b(?:[A-Za-z0-9_$]+_)?options\b/i;

function isSecretOption( name: string ): boolean {
	const lower = name.toLowerCase();
	return SECRET_OPTION_PREFIXES.some( ( prefix ) => lower.startsWith( prefix ) );
}

/**
 * Split a `(...),(...)` value list into its tuples, respecting quoted commas.
 * @param text
 */
export function splitTuples( text: string ): string[] {
	const tuples: string[] = [];
	let depth = 0;
	let inString = false;
	let escaped = false;
	let start = -1;

	for ( let index = 0; index < text.length; index += 1 ) {
		const character = text[ index ];

		if ( inString ) {
			if ( escaped ) {
				escaped = false;
			} else if ( character === '\\' ) {
				escaped = true;
			} else if ( character === "'" ) {
				inString = false;
			}
			continue;
		}

		if ( character === "'" ) {
			inString = true;
			continue;
		}

		if ( character === '(' ) {
			if ( depth === 0 ) {
				start = index;
			}
			depth += 1;
			continue;
		}

		if ( character === ')' ) {
			depth -= 1;
			if ( depth === 0 && start >= 0 ) {
				tuples.push( text.slice( start, index + 1 ) );
				start = -1;
			}
		}
	}

	if ( depth !== 0 || inString ) {
		throw new JoinDataError( 'The database dump could not be read, so the backup was not shared.' );
	}

	return tuples;
}

/**
 * The raw values of one tuple, in column order.
 * @param tuple
 */
export function splitValues( tuple: string ): string[] {
	const inner = tuple.slice( 1, -1 );
	const values: string[] = [];
	let inString = false;
	let escaped = false;
	let start = 0;

	for ( let index = 0; index < inner.length; index += 1 ) {
		const character = inner[ index ];

		if ( inString ) {
			if ( escaped ) {
				escaped = false;
			} else if ( character === '\\' ) {
				escaped = true;
			} else if ( character === "'" ) {
				inString = false;
			}
			continue;
		}

		if ( character === "'" ) {
			inString = true;
		} else if ( character === ',' ) {
			values.push( inner.slice( start, index ).trim() );
			start = index + 1;
		}
	}

	values.push( inner.slice( start ).trim() );
	return values;
}

function unquote( value: string ): string {
	if ( value.startsWith( "'" ) && value.endsWith( "'" ) ) {
		return value
			.slice( 1, -1 )
			.replace( /\\'/g, "'" )
			.replace( /\\\\/g, '\\' )
			.replace( /\\n/g, '\n' )
			.replace( /\\r/g, '\r' );
	}
	return value;
}

/**
 * Drop `staticscope_` rows from the options table of a mysqldump-style file.
 *
 * Rows are matched by option name rather than by searching for the secret,
 * so a post that happens to mention `staticscope_license_key` is left alone.
 * @param sql
 */
export function scrubSqlDump( sql: string ): string {
	const lines = sql.split( '\n' );
	const kept: string[] = [];

	for ( const line of lines ) {
		if ( ! /^INSERT INTO\s+`?[^`\s]+`?\s+VALUES\s*/i.test( line ) ) {
			kept.push( line );
			continue;
		}

		const table = line.match( /^INSERT INTO\s+`?([^`\s]+)`?\s+VALUES/i )?.[ 1 ] ?? '';
		if ( ! OPTIONS_TABLE.test( table ) ) {
			kept.push( line );
			continue;
		}

		const valuesAt = line.search( /VALUES\s*/i );
		const prefix = line.slice( 0, valuesAt ).replace( /\s*$/, ' ' );
		const body = line.slice( valuesAt ).replace( /^VALUES\s*/i, '' );
		const terminator = body.endsWith( ';' ) ? ';' : '';
		const tuples = splitTuples( terminator ? body.slice( 0, -1 ) : body );

		const keptTuples = tuples.filter( ( tuple ) => {
			const values = splitValues( tuple );
			const name = unquote( values[ 1 ] ?? '' );
			return ! isSecretOption( name );
		} );

		if ( keptTuples.length > 0 ) {
			kept.push( `${ prefix }VALUES ${ keptTuples.join( ',' ) }${ terminator }` );
		}
	}

	return kept.join( '\n' );
}
