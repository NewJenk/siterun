import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * `trash` resolves its native helper with `new URL()`, which the engine bundle
 * drops, so use the user's trash folder directly. Linux follows the
 * freedesktop layout; Windows gets a local folder because the desktop build is
 * not shipped there yet.
 */
function trashDirectories(): { files: string; info?: string } {
	if ( process.platform === 'darwin' ) {
		return { files: path.join( os.homedir(), '.Trash' ) };
	}

	if ( process.platform === 'linux' ) {
		const dataHome = process.env.XDG_DATA_HOME ?? path.join( os.homedir(), '.local', 'share' );
		const root = path.join( dataHome, 'Trash' );
		return { files: path.join( root, 'files' ), info: path.join( root, 'info' ) };
	}

	const localAppData = process.env.LOCALAPPDATA ?? os.tmpdir();
	return { files: path.join( localAppData, 'siterun-trash' ) };
}

async function availableName( directory: string, name: string ): Promise< string > {
	let candidate = name;
	for ( let index = 1; ; index++ ) {
		if ( ! fs.existsSync( path.join( directory, candidate ) ) ) {
			return candidate;
		}
		candidate = `${ name } ${ index }`;
	}
}

async function move( source: string, destination: string ): Promise< void > {
	try {
		await fs.promises.rename( source, destination );
	} catch ( error ) {
		if ( ( error as NodeJS.ErrnoException ).code !== 'EXDEV' ) {
			throw error;
		}
		await fs.promises.cp( source, destination, { recursive: true, errorOnExist: true, force: false } );
		await fs.promises.rm( source, { recursive: true, force: true } );
	}
}

export async function moveToTrash( targets: string | string[] ): Promise< void > {
	const { files, info } = trashDirectories();
	await fs.promises.mkdir( files, { recursive: true } );
	if ( info ) {
		await fs.promises.mkdir( info, { recursive: true } );
	}

	for ( const target of [ targets ].flat() ) {
		if ( ! fs.existsSync( target ) ) {
			continue;
		}

		const name = await availableName( files, path.basename( target ) );
		await move( target, path.join( files, name ) );

		if ( info ) {
			const original = path.resolve( target );
			const encoded = encodeURIComponent( original ).replace( /%2F/g, '/' );
			await fs.promises.writeFile(
				path.join( info, `${ name }.trashinfo` ),
				`[Trash Info]\nPath=${ encoded }\nDeletionDate=${ new Date().toISOString().slice( 0, 19 ) }\n`,
				'utf8'
			);
		}
	}
}
