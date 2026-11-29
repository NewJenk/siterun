import { session, type Session } from 'electron';

/**
 * Every local site shares the `localhost` host, and cookies are scoped by host
 * rather than port. One shared preview session would let a site on one port
 * read the WordPress admin cookies of a site on another. Each site therefore
 * gets its own persistent partition.
 */
const sessions = new Map< string, Session >();

function partitionFor( siteId: string ): string {
	const safeId = siteId.replace( /[^a-zA-Z0-9_-]/g, '' );
	return `persist:siterun-preview-${ safeId }`;
}

export function getPreviewSession( siteId: string ): Session {
	const partition = partitionFor( siteId );
	const existing = sessions.get( partition );
	if ( existing ) {
		return existing;
	}

	const created = session.fromPartition( partition );

	created.setPermissionRequestHandler( ( _contents, _permission, callback ) => {
		callback( false );
	} );
	created.setPermissionCheckHandler( () => false );

	// A page in the preview cannot write files behind the user's back. The
	// WordPress export flow and the app's own dialogs cover deliberate
	// downloads.
	created.on( 'will-download', ( event ) => {
		event.preventDefault();
	} );

	sessions.set( partition, created );
	return created;
}
