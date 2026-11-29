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
