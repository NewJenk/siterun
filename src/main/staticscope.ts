/**
 * Open StaticScope's Sync screen in WP Admin. StaticScope owns team
 * invitations and sync; siterun only sends the person there.
 */

import { openExternalUrl } from './security';
import { findSite } from './sites';

export async function openStaticScope( siteId: string ): Promise< void > {
	const site = await findSite( siteId );
	const url = new URL( '/wp-admin/admin.php', site.url );
	url.searchParams.set( 'page', 'staticscope-sync' );
	await openExternalUrl( url.toString() );
}
