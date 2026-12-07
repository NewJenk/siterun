import { __ } from '@wordpress/i18n';
import { SiterunArgv } from 'cli/types';

export const builder = ( yargs: SiterunArgv ) => {
	return yargs
		.option( 'skip-browser', {
			type: 'boolean',
			describe: __( 'Skip opening the site in browser after starting' ),
			default: false,
		} )
		.option( 'skip-log-details', {
			type: 'boolean',
			describe: __( 'Skip printing site URL and admin credentials after starting' ),
			default: false,
		} );
};

export const registerCommand = ( yargs: SiterunArgv ) => {
	return yargs.command( {
		command: 'start',
		describe: __( 'Start site' ),
		builder,
		handler: async ( argv ) => {
			const { commandHandler } = await import( 'cli/commands/site/start' );
			return commandHandler( argv );
		},
	} );
};
