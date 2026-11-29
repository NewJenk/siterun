import type { Rectangle } from 'electron';
import type { PreviewBounds } from '@shared/preview';

/** The only origin the preview may navigate to. */
export function previewOrigin( siteUrl: string ): string | null {
	try {
		const url = new URL( siteUrl );
		if ( url.protocol !== 'http:' && url.protocol !== 'https:' ) {
			return null;
		}
		return url.origin;
	} catch {
		return null;
	}
}

/** Same-origin web addresses only. Everything else belongs in a browser. */
export function isPreviewUrlAllowed( value: string, origin: string ): boolean {
	try {
		const url = new URL( value );
		if ( url.protocol !== 'http:' && url.protocol !== 'https:' ) {
			return false;
		}
		return url.origin === origin;
	} catch {
		return false;
	}
}

/**
 * Turn what the user typed into a same-origin URL. The origin is fixed, so
 * only a path, query or hash can be theirs to change.
 */
export function resolvePreviewAddress( value: string, origin: string ): URL | null {
	const input = String( value ?? '' ).trim();
	if ( ! input || input.length > 2048 ) {
		return null;
	}

	let url: URL;
	try {
		url = new URL( input, `${ origin }/` );
	} catch {
		return null;
	}

	if ( url.origin !== origin || url.username || url.password ) {
		return null;
	}

	return url;
}

function clamp( value: number, maximum: number ): number {
	if ( ! Number.isFinite( value ) ) {
		return 0;
	}
	return Math.min( Math.max( 0, Math.round( value ) ), Math.max( 0, maximum ) );
}

/** Keep a renderer-supplied rectangle inside the window's content area. */
export function normalizePreviewBounds(
	bounds: PreviewBounds,
	contentWidth: number,
	contentHeight: number
): Rectangle {
	const x = clamp( bounds.x, contentWidth );
	const y = clamp( bounds.y, contentHeight );
	const width = Math.min( clamp( bounds.width, contentWidth ), contentWidth - x );
	const height = Math.min( clamp( bounds.height, contentHeight ), contentHeight - y );

	return { x, y, width, height };
}

/** The pathname, or null when the value is not a URL. */
export function previewPathname( value: string ): string | null {
	try {
		return new URL( value ).pathname;
	} catch {
		return null;
	}
}
