import { ArgumentsCamelCase, Argv } from 'yargs';

export interface GlobalOptions {
	path: string;
}

export type SiterunArgv = Argv< GlobalOptions >;

// The parsed arguments of a command whose options are added by `builder`.
export type CommandArgs< Builder extends ( yargs: SiterunArgv ) => Argv< unknown > > =
	ArgumentsCamelCase< Builder extends ( yargs: SiterunArgv ) => Argv< infer Args > ? Args : never >;
