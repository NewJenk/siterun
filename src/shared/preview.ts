/** Types for the in-app site preview. Browser-safe, like everything in shared. */

export type PreviewDestination = 'site' | 'admin';

export interface PreviewBounds {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface PreviewState {
	siteId: string;
	siteName: string;
	url: string;
	title: string;
	loading: boolean;
	canGoBack: boolean;
	canGoForward: boolean;
	error: string | null;
}

export interface PreviewLoginResult {
	ok: boolean;
	message?: string;
}

export interface PreviewNavigateResult {
	ok: boolean;
	url?: string;
	message?: string;
}

export interface PreviewAddressParts {
	origin: string;
	path: string;
}

/** The fixed host and the editable path of a preview address. */
export function splitPreviewAddress( value: string ): PreviewAddressParts {
	try {
		const url = new URL( value );
		return {
			origin: url.host,
			path: `${ url.pathname }${ url.search }${ url.hash }`
		};
	} catch {
		return { origin: '', path: value };
	}
}
