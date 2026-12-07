import path from 'node:path';
import { updateConfig } from '@siterun/common/lib/config/store';
import { arePathsEqual, isWordPressDirectory } from '@siterun/common/lib/fs-utils';
import { __ } from '@wordpress/i18n';
import { Logger, LoggerError } from 'cli/logger';
import type { builder } from 'cli/commands/site/relink.command';
import type { CommandArgs } from 'cli/types';

const logger = new Logger< '' >();

export async function commandHandler( argv: CommandArgs< typeof builder > ): Promise< void > {
	const folder = path.resolve( argv.path );

	try {
		if ( ! isWordPressDirectory( folder ) ) {
			throw new LoggerError( __( 'That folder does not contain a WordPress site.' ) );
		}

		await updateConfig( ( config ) => {
			const site = config.sites.find( ( candidate ) => candidate.id === argv.id );
			if ( ! site ) {
				throw new LoggerError( __( 'That site is no longer in the library.' ) );
			}

			const other = config.sites.find(
				( candidate ) =>
					candidate.id !== site.id && arePathsEqual( candidate.path, folder )
			);
			if ( other ) {
				throw new LoggerError( __( 'That folder already belongs to another site.' ) );
			}

			site.path = folder;
		} );

		logger.reportSuccess( __( 'Site folder updated' ) );
	} catch ( error ) {
		logger.reportError(
			error instanceof LoggerError
				? error
				: new LoggerError( __( 'Could not update the site folder' ), error )
		);
	}
}
