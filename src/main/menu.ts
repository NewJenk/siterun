import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { MenuCommand } from '@shared/types';

const isMac = process.platform === 'darwin';

/**
 * The menu is deliberately small: everything a site needs is in the window.
 * Commands go through the app so they can open a window when there is none.
 */
export function buildMenu(
	showWindow: () => void,
	sendCommand: ( command: MenuCommand ) => void
): void {
	const template: MenuItemConstructorOptions[] = [
		...( isMac
			? [
					{
						label: 'siterun',
						submenu: [
							{ id: 'about', label: 'About siterun', click: () => sendCommand( 'about' ) },
							{
								id: 'settings',
								label: 'Settings…',
								accelerator: 'Cmd+,',
								click: () => sendCommand( 'settings' )
							},
							{ type: 'separator' as const },
							{ id: 'show-window', label: 'Show siterun', accelerator: 'Cmd+Shift+O', click: showWindow },
							{ type: 'separator' as const },
							{ role: 'quit' as const }
						]
					}
			  ]
			: [] ),
		{
			label: 'File',
			submenu: [
				{ id: 'new-site', label: 'New Site', accelerator: 'CmdOrCtrl+N', click: () => sendCommand( 'new-site' ) },
				{
					id: 'join-site',
					label: 'Join a StaticScope Site…',
					click: () => sendCommand( 'join-site' )
				},
				...( isMac
					? [
							{ label: 'Show siterun', click: showWindow },
							{ type: 'separator' as const },
							{ role: 'close' as const }
					  ]
					: [
							{
								id: 'settings',
								label: 'Settings…',
								accelerator: 'Ctrl+,',
								click: () => sendCommand( 'settings' )
							},
							{ type: 'separator' as const },
							{ id: 'about', label: 'About siterun', click: () => sendCommand( 'about' ) },
							{ type: 'separator' as const },
							{ role: 'quit' as const }
					  ] )
			]
		}
	];

	Menu.setApplicationMenu( Menu.buildFromTemplate( template ) );
}
