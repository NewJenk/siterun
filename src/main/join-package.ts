/**
 * Validate a `.staticscope` invitation before siterun creates a site for it.
 *
 * StaticScope installs what the package carries. siterun reads the manifest
 * first so a malformed or unexpected archive is refused before any WordPress
 * files exist on disk.
 */

import { createWriteStream, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import {
	JoinDataError,
	isStylesheet,
	parseJoinAccess,
	parseManifest
} from '../shared/join-schema.ts';
import type {
	JoinManifest,
	JoinPackageFiles,
	JoinPackageSummary
} from '../shared/types.ts';

const MANIFEST_NAME = 'staticscope.json';
const ACCESS_NAME = 'access.json';

const MAX_PACKAGE_BYTES = 8 * 1024 ** 3;
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_ACCESS_BYTES = 16 * 1024;
const MAX_ENTRY_BYTES = 4 * 1024 ** 3;
const MAX_TOTAL_BYTES = 8 * 1024 ** 3;
const MAX_ENTRIES = 512;
const COMPRESSION_RATIO = 500;

const THEME_NAME = /^themes\/([a-z0-9][a-z0-9._-]*)\.zip$/i;
const PLUGIN_NAME = /^plugins\/([a-z0-9][a-z0-9._-]*)\.zip$/i;

type EntryKind = 'manifest' | 'access' | 'theme' | 'plugin';

interface Part {
	entry: yauzl.Entry;
	kind: EntryKind;
	/** Stylesheet or plugin directory. */
	key: string;
}

function openZip( filePath: string ): Promise< yauzl.ZipFile > {
	return new Promise( ( resolve, reject ) => {
		yauzl.open(
			filePath,
			{
				lazyEntries: true,
				// The archive stays open after the entry list so its streams can
				// still be read; callers close it when they are done.
				autoClose: false,
				decodeStrings: true,
				validateEntrySizes: true,
				strictFileNames: true
			},
			( error, zip ) => {
				if ( error || ! zip ) {
					reject(
						new JoinDataError(
							'That file is not a StaticScope package. Choose the .staticscope file you were sent.'
						)
					);
					return;
				}
				resolve( zip );
			}
		);
	} );
}

function readEntries( zip: yauzl.ZipFile ): Promise< yauzl.Entry[] > {
	return new Promise( ( resolve, reject ) => {
		const entries: yauzl.Entry[] = [];

		zip.on( 'entry', ( entry: yauzl.Entry ) => {
			entries.push( entry );
			if ( entries.length > MAX_ENTRIES ) {
				reject( new JoinDataError( 'That package holds too many files for this app to read safely.' ) );
				return;
			}
			zip.readEntry();
		} );
		zip.once( 'end', () => resolve( entries ) );
		zip.once( 'error', () => {
			reject( new JoinDataError( 'That package could not be read. It may be incomplete.' ) );
		} );
		zip.readEntry();
	} );
}

function entryLimit( kind: EntryKind ): number {
	if ( kind === 'manifest' ) {
		return MAX_MANIFEST_BYTES;
	}
	if ( kind === 'access' ) {
		return MAX_ACCESS_BYTES;
	}
	return MAX_ENTRY_BYTES;
}

function entryMode( entry: yauzl.Entry ): number {
	// The unix mode lives in the high half of the external attributes.
	// eslint-disable-next-line no-bitwise
	return ( entry.externalFileAttributes >>> 16 ) & 0o170000;
}

function isUnsafeName( name: string ): boolean {
	return (
		name.length === 0 ||
		name.length > 300 ||
		name.includes( '\0' ) ||
		name.includes( '\\' ) ||
		name.startsWith( '/' ) ||
		path.posix.normalize( name ) !== name
	);
}

function classify( entry: yauzl.Entry ): Part | null {
	const name = entry.fileName;
	if ( isUnsafeName( name ) ) {
		return null;
	}

	if ( name === MANIFEST_NAME ) {
		return { entry, kind: 'manifest', key: '' };
	}
	if ( name === ACCESS_NAME ) {
		return { entry, kind: 'access', key: '' };
	}

	const themeKey = name.match( THEME_NAME )?.[ 1 ] ?? '';
	if ( isStylesheet( themeKey ) ) {
		return { entry, kind: 'theme', key: themeKey };
	}

	const pluginKey = name.match( PLUGIN_NAME )?.[ 1 ] ?? '';
	if ( pluginKey ) {
		return { entry, kind: 'plugin', key: pluginKey };
	}

	return null;
}

function assertPartsMatchManifest( parts: Part[], manifest: JoinManifest ): void {
	const themes = new Set(
		[ manifest.theme.stylesheet, manifest.theme.parent?.stylesheet ].filter(
			( value ): value is string => typeof value === 'string' && value !== ''
		)
	);
	const plugins = new Set(
		manifest.plugins
			.map( ( plugin ) => plugin.file.split( '/' )[ 0 ] ?? '' )
			.filter( ( name ) => name !== '' )
	);

	for ( const part of parts ) {
		if ( part.kind === 'theme' && ! themes.has( part.key ) ) {
			throw new JoinDataError(
				'That package contains a theme the manifest does not name, so it was not opened.'
			);
		}
		if ( part.kind === 'plugin' && ! plugins.has( part.key ) ) {
			throw new JoinDataError(
				'That package contains a plugin the manifest does not name, so it was not opened.'
			);
		}
	}
}

function readStream( zip: yauzl.ZipFile, entry: yauzl.Entry ): Promise< Readable > {
	return new Promise( ( resolve, reject ) => {
		zip.openReadStream( entry, ( error, stream ) => {
			if ( error || ! stream ) {
				reject( new JoinDataError( 'A file inside that package could not be read.' ) );
				return;
			}
			resolve( stream );
		} );
	} );
}

async function writeEntry(
	zip: yauzl.ZipFile,
	entry: yauzl.Entry,
	destination: string,
	limit: number
): Promise< void > {
	const stream = await readStream( zip, entry );
	let written = 0;

	const counter = new Transform( {
		transform( chunk: Buffer, _encoding, callback ) {
			written += chunk.length;
			if ( written > limit ) {
				callback( new JoinDataError( 'A file inside that package is larger than it claims.' ) );
				return;
			}
			callback( null, chunk );
		}
	} );

	await pipeline( stream, counter, createWriteStream( destination, { mode: 0o600 } ) );
}

interface ScannedPackage {
	zip: yauzl.ZipFile;
	parts: Part[];
	totalBytes: number;
}

function assertPath( filePath: string ): void {
	if (
		typeof filePath !== 'string' ||
		filePath.length === 0 ||
		filePath.length > 4096 ||
		! path.isAbsolute( filePath ) ||
		path.normalize( filePath ) !== filePath
	) {
		throw new JoinDataError( 'Choose the .staticscope file you were sent.' );
	}
}

/**
 * Open the archive and refuse it before reading any content if a single
 * entry is unexpected, duplicated, linked, encrypted or too large.
 * @param filePath
 */
async function scanPackage( filePath: string ): Promise< ScannedPackage > {
	assertPath( filePath );

	let size = 0;
	try {
		const stat = await fs.stat( filePath );
		if ( ! stat.isFile() ) {
			throw new Error( 'not a file' );
		}
		size = stat.size;
	} catch {
		throw new JoinDataError( 'That .staticscope file is no longer where it was.' );
	}

	if ( size === 0 || size > MAX_PACKAGE_BYTES ) {
		throw new JoinDataError( 'That package is too large to be a StaticScope site.' );
	}

	const zip = await openZip( filePath );

	try {
		const entries = await readEntries( zip );
		const parts: Part[] = [];
		const seen = new Set< string >();
		let totalBytes = 0;

		for ( const entry of entries ) {
			// Directory entries add nothing and are safe to skip.
			if ( entry.fileName.endsWith( '/' ) ) {
				continue;
			}

			const part = classify( entry );
			if ( ! part ) {
				throw new JoinDataError(
					'That package contains a file this app did not expect, so it was not opened.'
				);
			}

			if ( entry.isEncrypted() || entryMode( entry ) === 0o120000 ) {
				throw new JoinDataError( 'That package contains an encrypted file or a link, so it was not opened.' );
			}

			const limit = entryLimit( part.kind );
			if ( entry.uncompressedSize > limit ) {
				throw new JoinDataError( 'A file inside that package is too large.' );
			}
			if (
				entry.uncompressedSize > 8 * 1024 * 1024 &&
				entry.compressedSize > 0 &&
				entry.uncompressedSize / entry.compressedSize > COMPRESSION_RATIO
			) {
				throw new JoinDataError( 'A file inside that package expands far more than it should.' );
			}

			totalBytes += entry.uncompressedSize;
			if ( totalBytes > MAX_TOTAL_BYTES ) {
				throw new JoinDataError( 'That package is too large to unpack.' );
			}

			const identity = `${ part.kind }:${ part.key }`;
			if ( seen.has( identity ) ) {
				throw new JoinDataError( 'That package contains the same part twice, so it was not opened.' );
			}
			seen.add( identity );

			parts.push( part );
		}

		if ( ! parts.some( ( part ) => part.kind === 'manifest' ) ) {
			throw new JoinDataError( 'That package has no staticscope.json, so it is not a site share.' );
		}

		return { zip, parts, totalBytes };
	} catch ( error ) {
		zip.close();
		throw error;
	}
}

async function readManifest(
	zip: yauzl.ZipFile,
	entry: yauzl.Entry,
	directory: string
): Promise< JoinManifest > {
	const manifestPath = path.join( directory, MANIFEST_NAME );
	await writeEntry( zip, entry, manifestPath, MAX_MANIFEST_BYTES );

	try {
		return parseManifest( JSON.parse( await fs.readFile( manifestPath, 'utf8' ) ) );
	} catch ( error ) {
		if ( error instanceof JoinDataError ) {
			throw error;
		}
		throw new JoinDataError( "This package's staticscope.json is not readable." );
	}
}

async function checkAccess(
	zip: yauzl.ZipFile,
	entry: yauzl.Entry,
	directory: string
): Promise< void > {
	const accessPath = path.join( directory, ACCESS_NAME );
	await writeEntry( zip, entry, accessPath, MAX_ACCESS_BYTES );

	try {
		parseJoinAccess( JSON.parse( await fs.readFile( accessPath, 'utf8' ) ) );
	} catch ( error ) {
		if ( error instanceof JoinDataError ) {
			throw error;
		}
		throw new JoinDataError( "This package's access.json is not readable." );
	}
}

/**
 * Read the manifest and the list of parts. StaticScope installs the code
 * itself, so this does not unpack any theme or plugin zip.
 * @param filePath
 */
export async function readJoinPackageManifest( filePath: string ): Promise< JoinPackageSummary > {
	const { zip, parts, totalBytes } = await scanPackage( filePath );
	const directory = await fs.mkdtemp( path.join( tmpdir(), 'siterun-join-' ) );

	try {
		await fs.chmod( directory, 0o700 );
		const manifestEntry = parts.find( ( part ) => part.kind === 'manifest' )?.entry;
		if ( ! manifestEntry ) {
			throw new JoinDataError( 'That package has no staticscope.json, so it is not a site share.' );
		}

		const manifest = await readManifest( zip, manifestEntry, directory );
		assertPartsMatchManifest( parts, manifest );

		const accessEntry = parts.find( ( part ) => part.kind === 'access' )?.entry;
		if ( accessEntry ) {
			await checkAccess( zip, accessEntry, directory );
		}

		const files: JoinPackageFiles = {
			access: Boolean( accessEntry ),
			themes: parts.filter( ( part ) => part.kind === 'theme' ).map( ( part ) => part.key ),
			plugins: parts.filter( ( part ) => part.kind === 'plugin' ).map( ( part ) => part.key )
		};

		return { path: filePath, manifest, files, bytes: totalBytes };
	} finally {
		zip.close();
		await fs.rm( directory, { recursive: true, force: true } ).catch( () => undefined );
	}
}
