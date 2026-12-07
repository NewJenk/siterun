import type { SiterunApi } from '../shared/types';

declare global {
	interface Window {
		siterun: SiterunApi;
	}
}

export {};
