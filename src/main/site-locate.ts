import path from 'node:path';
import type { LocateSiteResult, Site } from '@shared/types';
import { CliError } from './cli';
import { findMovedSite, findSitesInRoot, isWordPressFolder } from './site-location';
import { findSite, listSites, relinkSite } from './sites';

/**
 * Follow a site that was renamed or moved while the app was not looking. This
 * only trusts the marker, so a copied site is never swapped for the original.
 */
export async function repairMovedSites(
	sites: Site[],
	defaultRoot: string | null
): Promise< boolean > {
	let changed = false;

	for ( const site of sites.filter( ( candidate ) => candidate.missing ) ) {
		const moved = await findMovedSite( site, [ path.dirname( site.path ), defaultRoot ] );
		if ( ! moved ) {
			continue;
		}
		try {
			await relinkSite( site.id, moved );
			changed = true;
		} catch {
			// Found but not updated. Leave it missing so the user can choose the
			// folder themselves.
		}
	}

	return changed;
}

/**
 * The folder is either the site itself or the folder that now holds the sites.
 * The latter repairs all the missing sites inside it in one go.
 */
export async function locateSite(
	siteId: string,
	folderPath: string
): Promise< LocateSiteResult > {
	const current = await findSite( siteId );
	const folder = path.resolve( folderPath );

	if ( isWordPressFolder( folder ) ) {
		await relinkSite( current.id, folder );
		return { relinked: 1 };
	}

	const matches = await findSitesInRoot(
		folder,
		( await listSites() ).filter( ( site ) => site.missing )
	);

	for ( const [ id, found ] of matches ) {
		await relinkSite( id, found );
	}

	if ( matches.size === 0 ) {
		throw new CliError( {
			message: 'No sites were found in that folder.',
			expected: true
		} );
	}

	return { relinked: matches.size };
}
