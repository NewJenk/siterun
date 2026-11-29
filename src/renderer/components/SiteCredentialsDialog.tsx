import { useEffect, useId, useRef, useState } from 'react';
import { __ } from '@wordpress/i18n';
import { Button, Dialog, InputControl, Notice, Stack, Text } from '@wordpress/ui';
import type { Site } from '@shared/types';

interface Props {
	site: Site | null;
	open: boolean;
	busy: boolean;
	onSave: ( username: string, password: string ) => void;
	onClose: () => void;
}

interface FormState {
	username: string;
	password: string;
}

function fromSite( site: Site ): FormState {
	return {
		username: site.adminUsername,
		password: site.adminPassword ?? ''
	};
}

export function SiteCredentialsDialog( { site, open, busy, onSave, onClose }: Props ) {
	const formId = useId();
	const [ form, setForm ] = useState< FormState | null >( site ? fromSite( site ) : null );
	const [ submitted, setSubmitted ] = useState( false );
	const wasOpen = useRef( false );

	useEffect( () => {
		if ( open && site && ! wasOpen.current ) {
			setForm( fromSite( site ) );
			setSubmitted( false );
		}
		wasOpen.current = open;
	}, [ open, site ] );

	if ( ! site || ! form ) {
		return null;
	}

	const update = < K extends keyof FormState >( key: K, value: FormState[ K ] ) => {
		setForm( ( current ) => ( current ? { ...current, [ key ]: value } : current ) );
	};

	let error: string | null = null;
	if ( ! form.username.trim() ) {
		error = __( 'Enter the WordPress username.', 'siterun' );
	} else if ( ! form.password ) {
		error = __( 'Enter the WordPress password.', 'siterun' );
	}

	const submit = () => {
		setSubmitted( true );
		if ( error ) {
			return;
		}
		onSave( form.username.trim(), form.password );
	};

	return (
		<Dialog.Root
			open={ open }
			onOpenChange={ ( next, details ) => {
				if ( next ) {
					return;
				}
				if ( busy ) {
					details.cancel();
					return;
				}
				onClose();
			} }
		>
			<Dialog.Popup size="small">
				<Dialog.Header>
					<Dialog.Title>{ __( 'Edit sign-in details', 'siterun' ) }</Dialog.Title>
					{ busy ? null : <Dialog.CloseIcon /> }
				</Dialog.Header>
				<Dialog.Content>
					<form
						id={ formId }
						onSubmit={ ( event ) => {
							event.preventDefault();
							submit();
						} }
						noValidate
					>
						<Stack direction="column" gap="lg">
							<Text variant="body-md">
								{ __(
									'These details are stored with the site and applied to WordPress. Changing the username renames the admin user, and changing the password sets it. If the site is running, saving restarts it.',
									'siterun'
								) }
							</Text>

							{ submitted && error ? (
								<Notice.Root intent="error" role="alert">
									<Notice.Description>{ error }</Notice.Description>
								</Notice.Root>
							) : null }

							<InputControl
								label={ __( 'Username', 'siterun' ) }
								value={ form.username }
								disabled={ busy }
								autoComplete="off"
								onChange={ ( event ) => update( 'username', event.currentTarget.value ) }
							/>
							<InputControl
								label={ __( 'Password', 'siterun' ) }
								type="password"
								value={ form.password }
								disabled={ busy }
								autoComplete="off"
								onChange={ ( event ) => update( 'password', event.currentTarget.value ) }
							/>
						</Stack>
					</form>
				</Dialog.Content>
				<Dialog.Footer>
					<Button variant="minimal" tone="neutral" disabled={ busy } onClick={ onClose }>
						{ __( 'Cancel', 'siterun' ) }
					</Button>
					<Button
						type="submit"
						form={ formId }
						loading={ busy }
						loadingAnnouncement={ __( 'Saving the sign-in details', 'siterun' ) }
					>
						{ __( 'Save details', 'siterun' ) }
					</Button>
				</Dialog.Footer>
			</Dialog.Popup>
		</Dialog.Root>
	);
}
