/**
 * Read and write `.staticscope` packages.
 *
 * The reader never derives a path from an archive name: every part is written
 * to a fixed, sanitised name in a private temporary folder. That makes a
 * zip-slip or a duplicated entry a rejected package rather than a file
 * somewhere it should not be.
 */

import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ZipArchive, type Archiver } from 'archiver';
import yauzl from 'yauzl';
import {
	JoinDataError,
	isStylesheet,
	parseJoinAccess,
	parseManifest,
	type JoinAccess
} from '../shared/join-schema.ts';
import type {
	JoinManifest,
	JoinPackageFiles,
	JoinPackageSummary
} from '../shared/types.ts';
import { scrubSqlDump } from './sql-scrub.ts';

const MANIFEST_NAME = 'staticscope.json';
const ACCESS_NAME = 'access.json';
const STARTER_NAME = 'site-starter.zip';

const MAX_PACKAGE_BYTES = 8 * 1024 ** 3;
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_ACCESS_BYTES = 16 * 1024;
const MAX_ENTRY_BYTES = 4 * 1024 ** 3;
const MAX_TOTAL_BYTES = 8 * 1024 ** 3;
const MAX_ENTRIES = 512;
/** A site backup is a whole WordPress, not a package of a few parts. */
const MAX_BACKUP_ENTRIES = 50_000;
const COMPRESSION_RATIO = 500;

const THEME_NAME = /^themes\/([a-z0-9][a-z0-9._-]*)\.zip$/i;
const PLUGIN_NAME = /^plugins\/([a-z0-9][a-z0-9._-]*)\.zip$/i;

type EntryKind = 'manifest' | 'access' | 'starter' | 'theme' | 'plugin';

interface Part {
	entry: yauzl.Entry;
	kind: EntryKind;
	/** Stylesheet or plugin directory. */
	key: string;
}

export interface OpenJoinPackage {
	manifest: JoinManifest;
	/** The repository token, when the invitation carried one. */
	access: JoinAccess | null;
	files: JoinPackageFiles;
	/** Extracted files, by canonical name. */
	paths: {
		starter: string | null;
		access: string | null;
		themes: Record< string, string >;
		plugins: Record< string, string >;
	};
	/** The private temp folder; remove it with `closeJoinPackage`. */
	directory: string;
	totalBytes: number;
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

function readEntries( zip: yauzl.ZipFile, limit = MAX_ENTRIES ): Promise< yauzl.Entry[] > {
	return new Promise( ( resolve, reject ) => {
		const entries: yauzl.Entry[] = [];

		zip.on( 'entry', ( entry: yauzl.Entry ) => {
			entries.push( entry );
			if ( entries.length > limit ) {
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
	if ( name === STARTER_NAME ) {
		return { entry, kind: 'starter', key: '' };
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

function partFileName( part: Part ): string {
	if ( part.kind === 'starter' ) {
		return STARTER_NAME;
	}
	const prefix = part.kind === 'theme' ? 'theme' : 'plugin';
	return `${ prefix }-${ part.key }.zip`;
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

/**
 * Read only the manifest and the list of parts. The preview needs nothing
 * more, so a large starter is not unpacked just to describe it.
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
		const files: JoinPackageFiles = {
			starter: parts.some( ( part ) => part.kind === 'starter' ),
			access: parts.some( ( part ) => part.kind === 'access' ),
			themes: parts.filter( ( part ) => part.kind === 'theme' ).map( ( part ) => part.key ),
			plugins: parts.filter( ( part ) => part.kind === 'plugin' ).map( ( part ) => part.key )
		};

		return { path: filePath, manifest, files, bytes: totalBytes };
	} finally {
		zip.close();
		await fs.rm( directory, { recursive: true, force: true } ).catch( () => undefined );
	}
}

/**
 * Open a package, validate its manifest and extract its parts.
 * @param filePath
 */
export async function openJoinPackage( filePath: string ): Promise< OpenJoinPackage > {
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

		const paths: OpenJoinPackage[ 'paths' ] = {
			starter: null,
			access: null,
			themes: {},
			plugins: {}
		};

		for ( const part of parts ) {
			if ( part.kind === 'manifest' ) {
				continue;
			}
			const name = partFileName( part );
			const destination = path.join( directory, name );

			await writeEntry( zip, part.entry, destination, part.kind === 'access' ? MAX_ACCESS_BYTES : MAX_ENTRY_BYTES );

			if ( part.kind === 'starter' ) {
				paths.starter = destination;
			} else if ( part.kind === 'theme' ) {
				paths.themes[ part.key ] = destination;
			} else if ( part.kind === 'plugin' ) {
				paths.plugins[ part.key ] = destination;
			} else if ( part.kind === 'access' ) {
				paths.access = destination;
			}
		}

		const files: JoinPackageFiles = {
			starter: paths.starter !== null,
			access: paths.access !== null,
			themes: Object.keys( paths.themes ),
			plugins: Object.keys( paths.plugins )
		};
		let access: JoinAccess | null = null;

		if ( paths.access ) {
			try {
				access = parseJoinAccess( JSON.parse( await fs.readFile( paths.access, 'utf8' ) ) );
			} catch ( error ) {
				if ( error instanceof JoinDataError ) {
					throw error;
				}
				throw new JoinDataError( "This package's access.json is not readable." );
			}
		}

		return { manifest, access, files, paths, directory, totalBytes };
	} catch ( error ) {
		await fs.rm( directory, { recursive: true, force: true } ).catch( () => undefined );
		throw error;
	} finally {
		zip.close();
	}
}


export async function closeJoinPackage( pkg: OpenJoinPackage ): Promise< void > {
	await fs.rm( pkg.directory, { recursive: true, force: true } ).catch( () => undefined );
}

function ignored( name: string ): boolean {
	return (
		/(^|\/)(\.git|node_modules|\.DS_Store|Thumbs\.db)(\/|$)/.test( name ) ||
		/\.(map|log|tmp|swp)$/.test( name )
	);
}

/** Symlinks are skipped rather than followed out of the theme or plugin. */
async function filesIn( directory: string ): Promise< string[] > {
	const found: string[] = [];

	async function walk( current: string, prefix: string ): Promise< void > {
		const entries = await fs.readdir( current, { withFileTypes: true } );
		for ( const entry of entries ) {
			const relative = prefix ? `${ prefix }/${ entry.name }` : entry.name;
			if ( ignored( relative ) ) {
				continue;
			}
			const absolute = path.join( current, entry.name );
			if ( entry.isDirectory() ) {
				await walk( absolute, relative );
			} else if ( entry.isFile() ) {
				found.push( relative );
			}
		}
	}

	await walk( directory, '' );
	return found;
}

export interface PackageParts {
	manifestJson: string;
	themes: Array< { stylesheet: string; directory: string } >;
	plugins: Array< { directory: string; name: string } >;
	starterPath: string | null;
	/** access.json, when an invitation carries the repository token. */
	accessPath?: string | null;
	/** Where the nested zips are built. Removed by the caller. */
	workDirectory: string;
	destination: string;
}

function zipDirectory(
	source: string,
	destination: string,
	folder: string
): Promise< void > {
	return new Promise< void >( ( resolve, reject ) => {
		const output = createWriteStream( destination );
		const archive = new ZipArchive( { zlib: { level: 9 } } );
		let failed = false;

		const fail = ( error: Error ) => {
			if ( failed ) {
				return;
			}
			failed = true;
			reject( error );
		};

		output.on( 'close', () => {
			if ( ! failed ) {
				resolve();
			}
		} );
		output.on( 'error', fail );
		archive.on( 'error', fail );
		archive.on( 'warning', ( warning: Error ) => fail( warning ) );
		archive.pipe( output );

		void ( async () => {
			for ( const file of await filesIn( source ) ) {
				archive.file( path.join( source, file ), { name: `${ folder }/${ file }` } );
			}
			await archive.finalize();
		} )().catch( fail );
	} );
}

/**
 * Write a package. The caller has already decided which code travels in it.
 * @param parts
 */
export async function writeJoinPackage( parts: PackageParts ): Promise< void > {
	if (
		parts.destination.length === 0 ||
		parts.destination.length > 4096 ||
		parts.destination.includes( '\0' ) ||
		! path.isAbsolute( parts.destination ) ||
		path.normalize( parts.destination ) !== parts.destination
	) {
		throw new JoinDataError( 'Choose where the package should be saved.' );
	}

	await fs.mkdir( path.dirname( parts.destination ), { recursive: true } );

	const nested: Array< { file: string; name: string } > = [];

	for ( const theme of parts.themes ) {
		if ( ! isStylesheet( theme.stylesheet ) ) {
			throw new JoinDataError( 'A theme name in the manifest is not valid.' );
		}
		const file = path.join( parts.workDirectory, `theme-${ theme.stylesheet }.zip` );
		await zipDirectory( theme.directory, file, theme.stylesheet );
		nested.push( { file, name: `themes/${ theme.stylesheet }.zip` } );
	}

	for ( const plugin of parts.plugins ) {
		if ( ! isStylesheet( plugin.name ) ) {
			throw new JoinDataError( 'A plugin name in the manifest is not valid.' );
		}
		const file = path.join( parts.workDirectory, `plugin-${ plugin.name }.zip` );
		await zipDirectory( plugin.directory, file, plugin.name );
		nested.push( { file, name: `plugins/${ plugin.name }.zip` } );
	}

	if ( parts.starterPath ) {
		nested.push( { file: parts.starterPath, name: STARTER_NAME } );
	}

	return new Promise< void >( ( resolve, reject ) => {
		const output = createWriteStream( parts.destination );
		const archive = new ZipArchive( { zlib: { level: 9 } } );
		let failed = false;

		const fail = ( error: Error ) => {
			if ( failed ) {
				return;
			}
			failed = true;
			reject( error );
		};

		output.on( 'close', () => {
			if ( ! failed ) {
				resolve();
			}
		} );
		output.on( 'error', fail );
		archive.on( 'error', fail );
		archive.on( 'warning', ( warning: Error ) => fail( warning ) );
		archive.pipe( output );

		void ( async () => {
			archive.append( parts.manifestJson, { name: MANIFEST_NAME } );
			if ( parts.accessPath ) {
				archive.append( createReadStream( parts.accessPath ), { name: ACCESS_NAME } );
			}
			for ( const entry of nested ) {
				archive.append( createReadStream( entry.file ), { name: entry.name, store: true } );
			}
			await archive.finalize();
		} )().catch( fail );
	} );
}


async function readAllText( stream: Readable, limit: number ): Promise< string > {
	const chunks: Buffer[] = [];
	let size = 0;

	for await ( const chunk of stream ) {
		const buffer = Buffer.isBuffer( chunk ) ? chunk : Buffer.from( chunk );
		size += buffer.length;
		if ( size > limit ) {
			throw new JoinDataError( 'The database dump is too large to check.' );
		}
		chunks.push( buffer );
	}

	return Buffer.concat( chunks ).toString( 'utf8' );
}

/** Wait for archiver to finish one entry before handing it the next stream. */
function waitForEntry( archive: Archiver, name: string ): Promise< void > {
	return new Promise< void >( ( resolve, reject ) => {
		const onEntry = ( entry: { name: string } ) => {
			if ( entry.name !== name ) {
				return;
			}
			cleanup();
			resolve();
		};
		const onError = ( error: Error ) => {
			cleanup();
			reject( error );
		};
		const cleanup = () => {
			archive.off( 'entry', onEntry );
			archive.off( 'error', onError );
		};

		archive.on( 'entry', onEntry );
		archive.on( 'error', onError );
	} );
}

/**
 * Copy a site backup, removing this site's credentials from its database dump.
 *
 * A backup is the easiest way to seed a new site, but it also carries the
 * licence key and the content sync token. Those are deleted here rather than
 * after import, because the file itself is what gets shared.
 * @param sourceZipPath
 * @param destinationZipPath
 */
export async function scrubStarterBackup(
	sourceZipPath: string,
	destinationZipPath: string
): Promise< void > {
	const zip = await openZip( sourceZipPath );

	try {
		const entries = await readEntries( zip, MAX_BACKUP_ENTRIES );

		await new Promise< void >( ( resolve, reject ) => {
			const output = createWriteStream( destinationZipPath );
			const archive = new ZipArchive( { zlib: { level: 9 } } );
			let failed = false;
			let scrubbed = 0;

			const fail = ( error: Error ) => {
				if ( failed ) {
					return;
				}
				failed = true;
				reject( error );
			};

			output.on( 'close', () => {
				if ( ! failed ) {
					resolve();
				}
			} );
			output.on( 'error', fail );
			archive.on( 'error', fail );
			archive.on( 'warning', ( warning: Error ) => fail( warning ) );
			archive.pipe( output );

			void ( async () => {
				for ( const entry of entries ) {
					if ( entry.fileName.endsWith( '/' ) ) {
						continue;
					}

					const name = entry.fileName;
					const wait = waitForEntry( archive, name );

					if ( /^sql\/[^/]+\.sql$/i.test( name ) ) {
						const stream = await readStream( zip, entry );
						const text = await readAllText( stream, MAX_ENTRY_BYTES );
						archive.append( scrubSqlDump( text ), { name } );
						scrubbed += 1;
					} else {
						const stream = await readStream( zip, entry );
						archive.append( stream, { name } );
					}

					await wait;
				}

				if ( scrubbed === 0 ) {
					throw new JoinDataError(
						'The backup had no database dump, so it could not be checked for secrets.'
					);
				}

				await archive.finalize();
			} )().catch( fail );
		} );
	} finally {
		zip.close();
	}
}
