import type { ImportExportEventEmitter } from '../events';
import type { ConfigSite } from '@siterun/common/lib/config/schema';
import type { Ignore } from 'ignore';

export interface ExportOptions {
	site: ConfigSite;
	backupFile: string;
	includes: { [ index in ExportOptionsIncludes ]: boolean };
	phpVersion: string;
	splitDatabaseDumpByTable?: boolean;
	specificSelectionPaths?: string[];
	ignoreFilter?: Ignore;
	// Leave the local-only constants siterun writes out of the archived wp-config.php
	stripSiterunWpConfigConstants?: boolean;
}

type ExportOptionsIncludes = 'wpContent' | 'database';

export interface BackupContents {
	backupFile: string;
	sqlFiles: string[];
}

export interface Exporter extends ImportExportEventEmitter {
	canHandle: () => Promise< boolean >;
	export: () => Promise< void >;
}

export type NewExporter = new ( options: ExportOptions ) => Exporter;

export interface SiterunJson {
	phpVersion: string;
	wordpressVersion?: string;
	siteUrl: string;
	plugins: SiterunJsonPluginOrTheme[];
	themes: SiterunJsonPluginOrTheme[];
}

export interface SiterunJsonPluginOrTheme {
	name: string;
	status: 'active' | 'inactive';
	version: string;
}
