import { __ } from '@wordpress/i18n';
import { SiterunArgv } from 'cli/types';

export const builder = ( yargs: SiterunArgv ) => {
	return yargs.option( 'format', {
		type: 'string',
		choices: [ 'table', 'json' ] as const,
		default: 'table' as const,
		description: __( 'Output format' ),
	} );
};

export const registerCommand = ( yargs: SiterunArgv ) => {
	return yargs.command( {
		command: 'status',
		describe: __( 'Get status of site' ),
		builder,
		handler: async ( argv ) => {
			const { commandHandler } = await import( 'cli/commands/site/status' );
			return commandHandler( argv );
		},
	} );
};
