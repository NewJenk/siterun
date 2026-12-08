import path from 'node:path';
import { app } from 'electron';

/** Where the site engine keeps its runtime: config, PHP, WordPress versions and email. */
export function engineDirectory(): string {
	return process.env.SITERUN_CONFIG_DIR ?? path.join( app.getPath( 'userData' ), 'engine' );
}
