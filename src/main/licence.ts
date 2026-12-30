/**
 * The StaticScope licence server, the one place a paid build can come from.
 *
 * The key is a signed token minted after a purchase; it is sent in the query
 * string as the server expects, and is never logged, shown in an error or
 * written anywhere in siterun. A product is only downloaded over https and
 * only when the manifest lists it.
 */

import { createWriteStream, promises as fs } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
	JoinDataError,
	parseLicenceProducts,
	type LicenceProducts
} from '../shared/join-schema.ts';

const UPDATE_ENDPOINT = 'https://downloads.getstaticscope.com/updates';
const KEY_PATTERN = /^SC(?:-[0-9A-HJKMNP-TV-Z]{4}){8}$/;
const MAX_JSON_BYTES = 512 * 1024;
const MAX_PRODUCT_BYTES = 128 * 1024 * 1024;

export function normalizeLicenceKey( value: string ): string {
	const trimmed = value.trim().toUpperCase();
	let body = trimmed.replace( /[^A-Z0-9]/g, '' );

	if ( body.startsWith( 'SC' ) ) {
		body = body.slice( 2 );
	}

	// The same harmless misreadings the WordPress plugin accepts.
	body = body.replace( /O/g, '0' ).replace( /[IL]/g, '1' );

	if ( ! /^[0-9A-HJKMNP-TV-Z]{32}$/.test( body ) ) {
		return trimmed;
	}

	return `SC-${ body.match( /.{4}/g )?.join( '-' ) ?? body }`;
}

export function isValidLicenceKey( key: string ): boolean {
	return KEY_PATTERN.test( key );
}

async function readCapped( response: Response, limit: number ): Promise< string > {
	if ( ! response.body ) {
		return '';
	}

	const chunks: Buffer[] = [];
	let size = 0;

	const stream = Readable.fromWeb(
		response.body as unknown as import('node:stream/web').ReadableStream< Uint8Array >
	);

	for await ( const chunk of stream ) {
		const buffer = Buffer.from( chunk as Buffer );
		size += buffer.length;
		if ( size > limit ) {
			throw new JoinDataError( 'The StaticScope server sent more than this app will read.' );
		}
		chunks.push( buffer );
	}

	return Buffer.concat( chunks ).toString( 'utf8' );
}

/**
 * The products a key is entitled to, keyed by plugin file.
 * @param key
 * @param siteUrl
 */
export async function fetchLicenceProducts(
	key: string,
	siteUrl: string
): Promise< LicenceProducts > {
	if ( ! isValidLicenceKey( key ) ) {
		throw new JoinDataError(
			'That does not look like a StaticScope key. It starts with SC- and has eight groups of four characters.'
		);
	}

	const url = new URL( UPDATE_ENDPOINT );
	url.searchParams.set( 'key', key );
	if ( siteUrl ) {
		url.searchParams.set( 'site', siteUrl );
	}

	let response: Response;
	try {
		response = await fetch( url, {
			signal: AbortSignal.timeout( 20_000 ),
			redirect: 'error',
			headers: { Accept: 'application/json' }
		} );
	} catch {
		throw new JoinDataError(
			'The StaticScope server could not be reached. Check your connection, or join without the key and add the plugin zips instead.'
		);
	}

	if ( response.status === 400 || response.status === 403 ) {
		throw new JoinDataError(
			'That StaticScope key was not accepted. Check it, or join without the key and add the plugin zips instead.'
		);
	}

	if ( ! response.ok ) {
		throw new JoinDataError(
			'The StaticScope server had a problem checking that key. Try again in a moment, or join without the key.'
		);
	}

	const text = await readCapped( response, MAX_JSON_BYTES );
	let payload: unknown;

	try {
		payload = JSON.parse( text );
	} catch {
		throw new JoinDataError( 'The StaticScope server sent an answer this app did not understand.' );
	}

	return parseLicenceProducts( payload );
}

/**
 * Save one product zip, refusing anything that is not an https zip of a
 * sensible size. WP-CLI validates the theme or plugin inside it.
 * @param value
 * @param destination
 */
export async function downloadLicenceProduct( value: string, destination: string ): Promise< void > {
	let url: URL;
	try {
		url = new URL( value );
	} catch {
		throw new JoinDataError( 'The StaticScope server gave a download address this app will not use.' );
	}

	if ( url.protocol !== 'https:' || url.username || url.password ) {
		throw new JoinDataError( 'The StaticScope server gave a download address this app will not use.' );
	}

	let response: Response;
	try {
		response = await fetch( url, {
			signal: AbortSignal.timeout( 120_000 ),
			redirect: 'follow'
		} );
	} catch {
		throw new JoinDataError( 'A StaticScope download did not finish. Check your connection and try again.' );
	}

	if ( ! response.ok || ! response.body ) {
		throw new JoinDataError( 'A StaticScope download was refused. Check your licence, then try again.' );
	}

	if ( new URL( response.url ).protocol !== 'https:' ) {
		throw new JoinDataError( 'A StaticScope download was redirected away from https, so it was stopped.' );
	}

	const declared = Number( response.headers.get( 'content-length' ) ?? 0 );
	if ( declared > MAX_PRODUCT_BYTES ) {
		throw new JoinDataError( 'A StaticScope download is larger than this app will install.' );
	}

	let written = 0;
	const counter = new Transform( {
		transform( chunk: Buffer, _encoding, callback ) {
			written += chunk.length;
			if ( written > MAX_PRODUCT_BYTES ) {
				callback( new JoinDataError( 'A StaticScope download is larger than this app will install.' ) );
				return;
			}
			callback( null, chunk );
		}
	} );

	try {
		await pipeline(
			Readable.fromWeb(
				response.body as unknown as import('node:stream/web').ReadableStream< Uint8Array >
			),
			counter,
			createWriteStream( destination, { mode: 0o600 } )
		);
	} catch ( error ) {
		await fs.rm( destination, { force: true } ).catch( () => undefined );
		throw error;
	}

	const handle = await fs.open( destination, 'r' );
	try {
		const header = Buffer.alloc( 4 );
		await handle.read( header, 0, 4, 0 );
		if ( header.toString( 'binary' ) !== 'PK\u0003\u0004' ) {
			throw new JoinDataError( 'A StaticScope download was not a plugin package.' );
		}
	} catch ( error ) {
		if ( error instanceof JoinDataError ) {
			await fs.rm( destination, { force: true } ).catch( () => undefined );
		}
		throw error;
	} finally {
		await handle.close();
	}
}
