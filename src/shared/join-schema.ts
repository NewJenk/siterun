/**
 * The shape of a join manifest, checked before any of it is used.
 *
 * A package can arrive from anywhere a person can copy a file from, so every
 * value that becomes a path, a command argument or a download is bounded here
 * rather than trusted later.
 */

import { z } from 'zod';
import type { JoinManifest } from './types';

/** A package or manifest that cannot be used, with a sentence to show. */
export class JoinDataError extends Error {
	constructor( message: string ) {
		super( message );
		this.name = 'JoinDataError';
	}
}

const PLUGIN_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\.php$/;
const STYLESHEET = /^[a-z0-9][a-z0-9._-]{0,99}$/i;
const SLUG = /^[a-z0-9][a-z0-9._-]{0,99}$/i;
const VERSION = /^[0-9][0-9A-Za-z.+~_-]{0,39}$/;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const PERMALINKS = /^\/[A-Za-z0-9%_./{},:-]*$/;

export function isHttpsUrl( value: string ): boolean {
	try {
		const url = new URL( value );
		return url.protocol === 'https:' && ! url.username && ! url.password && value.length <= 2048;
	} catch {
		return false;
	}
}

function isLoopback( hostname: string ): boolean {
	const host = hostname.toLowerCase();
	return (
		host === 'localhost' ||
		host.endsWith( '.localhost' ) ||
		host === '127.0.0.1' ||
		host === '::1' ||
		host === '[::1]'
	);
}

/**
 * A content repository must be HTTPS, except on this computer. A local Git
 * server is how someone tries sync without a hosted repository, and loopback
 * traffic never leaves the machine.
 * @param value
 */
export function isSafeRepositoryUrl( value: string ): boolean {
	try {
		const url = new URL( value );
		if ( url.username || url.password || value.length > 2048 ) {
			return false;
		}
		return url.protocol === 'https:' || ( url.protocol === 'http:' && isLoopback( url.hostname ) );
	} catch {
		return false;
	}
}

const httpsUrl = z
	.string()
	.max( 2048 )
	.refine( isHttpsUrl, 'Use an https address.' );

const repositoryUrl = z
	.string()
	.max( 2048 )
	.refine( isSafeRepositoryUrl, 'Use an https address, or http on this computer.' );

/** A writer that has nothing to say often sends an empty string. */
const optionalVersion = z.preprocess(
	( value ) => ( value === '' ? undefined : value ),
	z.string().regex( VERSION ).optional()
);

const optionalHttpsUrl = z.preprocess(
	( value ) => ( value === '' ? undefined : value ),
	httpsUrl.optional()
);

const sourceSchema = z.union( [
	z.object( {
		type: z.literal( 'wordpress.org' ),
		slug: z.string().regex( SLUG ),
		version: optionalVersion,
		fallback: z.literal( 'manual' ).optional()
	} ),
	z.object( {
		type: z.literal( 'url' ),
		url: httpsUrl,
		sha256: z
			.string()
			.regex( /^[a-f0-9]{64}$/i )
			.optional()
	} ),
	z.object( {
		type: z.literal( 'licensed' ),
		product: z.string().regex( SLUG )
	} ),
	z.object( {
		type: z.literal( 'manual' ),
		slug: z.string().regex( SLUG ).optional(),
		version: optionalVersion
	} )
] );

const themeBaseSchema = z.object( {
	stylesheet: z.string().regex( STYLESHEET ),
	name: z.string().max( 200 ).optional(),
	version: optionalVersion,
	hash: z.string().max( 64 ).optional(),
	files: z.record( z.string().max( 300 ), z.string().max( 64 ) ).optional(),
	source: sourceSchema.optional().catch( undefined )
} );

const themeSchema = themeBaseSchema.extend( {
	parent: themeBaseSchema.optional()
} );

const pluginSchema = z.object( {
	file: z.string().regex( PLUGIN_FILE ),
	name: z.string().max( 200 ).optional(),
	version: optionalVersion,
	source: sourceSchema.optional().catch( undefined )
} );

export const joinManifestSchema = z.object( {
	format: z.literal( 1 ),
	generator: z.string().max( 120 ).optional(),
	generated_at: z.string().max( 40 ).optional(),
	site: z
		.object( {
			id: z.string().max( 64 ).optional(),
			title: z.string().max( 300 ).optional(),
			url: z.string().max( 2048 ).optional()
		} )
		.optional(),
	wordpress: optionalVersion,
	php: z.preprocess(
		( value ) => ( value === '' ? undefined : value ),
		z
			.string()
			.regex( /^\d{1,2}\.\d{1,2}(\.\d{1,2})?$/ )
			.optional()
	),
	theme: themeSchema,
	plugins: z.array( pluginSchema ).max( 200 ).default( [] ),
	permalinks: z.preprocess(
		( value ) => ( value === '' ? undefined : value ),
		z.string().max( 200 ).regex( PERMALINKS ).optional()
	),
	post_types: z
		.array( z.string().max( 32 ).regex( SLUG ) )
		.max( 100 )
		.optional(),
	content: z
		.object( {
			repo: z.preprocess(
				( value ) => ( value === '' ? undefined : value ),
				repositoryUrl.optional()
			),
			branch: z.preprocess(
				( value ) => ( value === '' ? undefined : value ),
				z.string().regex( BRANCH ).optional()
			),
			access: z.enum( [ 'included', 'separate' ] ).optional()
		} )
		.nullish(),
	starter: z
		.union( [
			z.object( {
				url: optionalHttpsUrl,
				sha256: z
					.string()
					.regex( /^[a-f0-9]{64}$/i )
					.optional()
			} )
		] )
		.nullish()
} );

/** The token file inside an invitation. Kept out of the manifest. */
export const accessFileSchema = z.object( {
	token: z.string().min( 1 ).max( 4096 ),
	username: z.string().max( 200 ).optional()
} );

export type JoinAccess = z.infer< typeof accessFileSchema >;

/** A licence server response: plugin file => current version and download. */
export const licenceProductsSchema = z.record(
	z.string().regex( PLUGIN_FILE ),
	z.object( {
		version: z.string().max( 40 ).optional(),
		download_url: httpsUrl
	} )
);

export type LicenceProducts = z.infer< typeof licenceProductsSchema >;

function firstIssue( error: z.ZodError ): string {
	const issue = error.issues[ 0 ];
	if ( ! issue ) {
		return '';
	}
	const path = issue.path.join( '.' );
	return path ? `${ path }: ${ issue.message }` : issue.message;
}

/**
 * Parse a manifest, or say what is wrong with it in one sentence.
 * @param value
 */
export function parseManifest( value: unknown ): JoinManifest {
	const parsed = joinManifestSchema.safeParse( value );
	if ( ! parsed.success ) {
		throw new JoinDataError(
			`This package's staticscope.json is not valid (${ firstIssue( parsed.error ) }).`
		);
	}
	return parsed.data as JoinManifest;
}

/**
 * Parse the licence server's response. One unreadable entry is dropped rather
 * than failing every product, because the server may add fields over time.
 * @param value
 */
export function parseLicenceProducts( value: unknown ): LicenceProducts {
	if ( typeof value !== 'object' || value === null || Array.isArray( value ) ) {
		throw new JoinDataError( 'The StaticScope server sent an answer this app did not understand.' );
	}

	const products: LicenceProducts = {};

	for ( const [ file, entry ] of Object.entries( value ) ) {
		const parsed = licenceProductsSchema.safeParse( { [ file ]: entry } );
		if ( parsed.success ) {
			Object.assign( products, parsed.data );
		}
	}

	return products;
}

/**
 * Read access.json, or throw the sentence shown when it is malformed.
 * @param value
 */
export function parseJoinAccess( value: unknown ): JoinAccess {
	const parsed = accessFileSchema.safeParse( value );
	if ( ! parsed.success ) {
		throw new JoinDataError( "This package's access.json is not valid." );
	}
	return parsed.data;
}

export function isPluginFile( value: string ): boolean {
	return PLUGIN_FILE.test( value );
}

export function isStylesheet( value: string ): boolean {
	return STYLESHEET.test( value );
}
