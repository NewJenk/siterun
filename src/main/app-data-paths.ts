import path from 'node:path';

/**
 * The folder Electron uses when no `--user-data-dir` is given. A custom data
 * folder must never treat this one as a legacy folder to move: tests and
 * anyone passing `--user-data-dir` would otherwise move the real app's data.
 */
export function isDefaultUserDataPath(
	previous: string,
	appData: string,
	appName: string,
	platform: NodeJS.Platform = process.platform
): boolean {
	const current = path.join( appData, appName );
	return platform === 'linux'
		? path.resolve( previous ) === path.resolve( current )
		: previous.toLowerCase() === current.toLowerCase();
}
