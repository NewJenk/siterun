import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import type { Site } from '@shared/types';

const MARKER_DIRECTORY = '.siterun';
const MARKER_FILE = 'site.json';
const MARKER_VERSION = 1;

type LocatedSite = Pick< Site, 'id' | 'path' >;
type ListedSite = LocatedSite & Pick< Site, 'missing' >;

/** WordPress's own files, enough to know we are looking at a site rather than a parent. */
export function isWordPressFolder( folder: string ): boolean {
	return (
		existsSync( path.join( folder, 'wp-content' ) ) &&
		existsSync( path.join( folder, 'wp-includes' ) ) &&
		existsSync( path.join( folder, 'wp-load.php' ) )
	);
}

export function siteMarkerPath( folder: string ): string {
	return path.join( folder, MARKER_DIRECTORY, MARKER_FILE );
}

/**
 * The marker only names the site. It carries no settings or credentials, so
 * it is safe to travel with the folder in a backup or a git checkout.
 */
export async function readSiteMarker( folder: string ): Promise< string | null > {
	try {
		const raw = await fs.readFile( siteMarkerPath( folder ), 'utf8' );
		const marker = JSON.parse( raw ) as { id?: unknown };
		return typeof marker.id === 'string' && marker.id ? marker.id : null;
	} catch {
		return null;
	}
}

export async function writeSiteMarker( folder: string, siteId: string ): Promise< void > {
	await fs.mkdir( path.join( folder, MARKER_DIRECTORY ), { recursive: true } );
	await fs.writeFile(
		siteMarkerPath( folder ),
		`${ JSON.stringify( { version: MARKER_VERSION, id: siteId }, null, '\t' ) }\n`,
		{ mode: 0o644 }
	);
}

/** Mark sites that are still on disk, so a later rename can be followed. */
export async function ensureSiteMarkers( sites: ListedSite[] ): Promise< void > {
	const known = new Set( sites.map( ( site ) => site.id ) );

	await Promise.all(
		sites
			.filter( ( site ) => ! site.missing )
			.map( async ( site ) => {
				try {
					const marker = await readSiteMarker( site.path );
					// A marker for another site that is still in the library is not
					// ours to relabel. An orphan can be adopted by this record.
					if ( marker === null || ! known.has( marker ) ) {
						await writeSiteMarker( site.path, site.id );
					}
				} catch {
					// A read-only folder is still usable, it just cannot be found by
					// its marker after someone renames it.
				}
			} )
	);
}

async function foldersIn( root: string ): Promise< string[] > {
	try {
		const entries = await fs.readdir( root, { withFileTypes: true } );
		return entries
			.filter( ( entry ) => entry.isDirectory() && ! entry.name.startsWith( '.' ) )
			.map( ( entry ) => path.resolve( root, entry.name ) );
	} catch {
		return [];
	}
}

/**
 * The one folder inside these roots whose marker names this site. Ambiguity
 * returns null: a copied site and its original must not be swapped silently.
 */
export async function findMovedSite(
	site: LocatedSite,
	roots: Array< string | null | undefined >
): Promise< string | null > {
	const matches = new Set< string >();

	for ( const root of new Set(
		roots.filter( ( candidate ): candidate is string => Boolean( candidate ) )
	) ) {
		for ( const folder of await foldersIn( root ) ) {
			if ( isWordPressFolder( folder ) && ( await readSiteMarker( folder ) ) === site.id ) {
				matches.add( folder );
			}
		}
	}

	if ( matches.size !== 1 ) {
		return null;
	}

	const [ only ] = matches;
	return only ?? null;
}

/**
 * The sites a chosen folder now contains: by marker first, then by the old
 * folder name. A name match makes a moved sites folder work even for sites
 * that predate the marker.
 */
export async function findSitesInRoot(
	root: string,
	sites: LocatedSite[]
): Promise< Map< string, string > > {
	const folders = ( await foldersIn( root ) ).filter( isWordPressFolder );
	const byMarker = new Map< string, string[] >();

	for ( const folder of folders ) {
		const siteId = await readSiteMarker( folder );
		if ( ! siteId ) {
			continue;
		}
		byMarker.set( siteId, [ ...( byMarker.get( siteId ) ?? [] ), folder ] );
	}

	const used = new Set< string >();
	const matches = new Map< string, string >();

	for ( const site of sites ) {
		const named = path.resolve( root, path.basename( site.path ) );
		const marked = ( byMarker.get( site.id ) ?? [] ).filter( ( folder ) => ! used.has( folder ) );

		let found: string | null = null;
		if ( marked.length === 1 ) {
			found = marked[ 0 ] ?? null;
		} else if ( marked.length === 0 && ! used.has( named ) && isWordPressFolder( named ) ) {
			found = named;
		}

		if ( found ) {
			used.add( found );
			matches.set( site.id, found );
		}
	}

	return matches;
}
