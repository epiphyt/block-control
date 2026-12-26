/**
 * The viewport control and the site-wide synchronization of media queries.
 *
 * Media queries typed in the editor are stored site-wide on save, which makes
 * them available to every other block afterwards.
 */
const {
	Admin,
	Editor,
	PageUtils,
	test,
	expect,
} = require( '@wordpress/e2e-test-utils-playwright' );

const {
	anonymousContext,
	loginAs,
	openVisibilityPanel,
} = require( '../utils' );

const CONDITION = '(min-width: 1234px)';

/**
 * Get the viewport control of the currently selected block.
 *
 * @param	{import('@playwright/test').Locator}	panel The Visibility panel
 * @return	{import('@playwright/test').Locator} The viewport control
 */
const getViewportControl = ( panel ) =>
	panel.locator( '.block-control__viewports' );

test.describe( 'Viewport control', () => {
	test.beforeEach( async ( { admin, editor } ) => {
		await admin.createNewPost();
		await editor.insertBlock( {
			name: 'core/paragraph',
			attributes: { content: 'Viewport test' },
		} );
	} );

	test.afterEach( async ( { requestUtils } ) => {
		await requestUtils.deleteAllPosts();
	} );

	test( 'a preset can be selected and removed', async ( {
		editor,
		page,
	} ) => {
		const panel = await openVisibilityPanel( page, editor );
		const control = getViewportControl( panel );

		await control
			.getByRole( 'button', { name: 'Add media query' } )
			.click();

		const select = control.getByRole( 'combobox', {
			name: 'Media query 1',
		} );

		await expect( select ).toBeVisible();
		await select.selectOption( 'mobile' );

		await expect
			.poll( async () => ( await editor.getBlocks() )[ 0 ].attributes )
			.toMatchObject( { hideViewports: [ 'mobile' ] } );

		await control
			.getByRole( 'button', { name: 'Remove media query' } )
			.click();

		await expect
			.poll( async () => ( await editor.getBlocks() )[ 0 ].attributes )
			.toMatchObject( { hideViewports: [] } );
	} );

	test( 'an invalid custom media query is rejected', async ( {
		editor,
		page,
	} ) => {
		const panel = await openVisibilityPanel( page, editor );
		const control = getViewportControl( panel );

		await control
			.getByRole( 'button', { name: 'Add media query' } )
			.click();
		await control
			.getByRole( 'button', { name: 'Use a custom media query' } )
			.click();

		const input = control.getByRole( 'textbox', {
			name: 'Media query 1',
		} );

		await input.fill( 'nonsense' );

		await expect(
			control.getByText( 'This is not a valid media query.' )
		).toBeVisible();

		await input.press( 'Enter' );

		// an invalid condition must not end up as a block attribute
		await expect
			.poll( async () => ( await editor.getBlocks() )[ 0 ].attributes )
			.toMatchObject( { hideViewports: [] } );
	} );

	test( 'a custom media query is stored site-wide on save', async ( {
		admin,
		editor,
		page,
		requestUtils,
	} ) => {
		const panel = await openVisibilityPanel( page, editor );
		const control = getViewportControl( panel );

		await control
			.getByRole( 'button', { name: 'Add media query' } )
			.click();
		await control
			.getByRole( 'button', { name: 'Use a custom media query' } )
			.click();
		await control
			.getByRole( 'textbox', { name: 'Media query 1' } )
			.fill( CONDITION );
		await control
			.getByRole( 'textbox', { name: 'Media query 1' } )
			.press( 'Enter' );

		await expect
			.poll( async () => ( await editor.getBlocks() )[ 0 ].attributes )
			.toMatchObject( { hideViewports: [ CONDITION ] } );

		const syncRequest = page.waitForRequest(
			( request ) =>
				request.url().includes( '/block-control/v1/viewports' ) &&
				request.method() === 'POST'
		);

		await editor.publishPost();
		await syncRequest;

		// the condition is now available site-wide
		await expect
			.poll( async () => {
				const response = await requestUtils.rest( {
					path: '/block-control/v1/viewports',
				} );

				return response.viewports;
			} )
			.toContain( CONDITION );

		// and is offered as an option on another post
		await admin.createNewPost();
		await editor.insertBlock( {
			name: 'core/paragraph',
			attributes: { content: 'Second post' },
		} );

		const secondPanel = await openVisibilityPanel( page, editor );
		const secondControl = getViewportControl( secondPanel );

		await secondControl
			.getByRole( 'button', { name: 'Add media query' } )
			.click();

		await expect(
			secondControl
				.getByRole( 'combobox', { name: 'Media query 1' } )
				.getByRole( 'option', { name: CONDITION } )
		).toBeAttached();
	} );

	test( 'comparison operators work without the permission to use unfiltered HTML', async ( {
		browser,
		requestUtils,
	} ) => {
		const condition = '(width < 400px) or (width > 900px)';

		const user = await requestUtils.createUser( {
			username: 'block-control-author',
			email: 'author@block-control.test',
			password: 'block-control-author-pw',
			roles: [ 'author' ],
		} );

		// the welcome guide of a new user would cover the editor
		await requestUtils.rest( {
			data: {
				meta: {
					persisted_preferences: {
						_modified: new Date().toISOString(),
						'core/edit-post': { welcomeGuide: false },
					},
				},
			},
			method: 'POST',
			path: `/wp/v2/users/${ user.id }`,
		} );

		const { context, page } = await loginAs(
			browser,
			'block-control-author',
			'block-control-author-pw'
		);
		const editor = new Editor( { page } );
		const pageUtils = new PageUtils( {
			browserName: 'chromium',
			page,
		} );
		const admin = new Admin( { editor, page, pageUtils } );

		await admin.createNewPost( { title: 'Comparison operators' } );
		await editor.insertBlock( {
			name: 'core/paragraph',
			attributes: { content: 'Comparison probe' },
		} );

		const control = getViewportControl(
			await openVisibilityPanel( page, editor )
		);

		await control
			.getByRole( 'button', { name: 'Add media query' } )
			.click();
		await control
			.getByRole( 'button', { name: 'Use a custom media query' } )
			.click();

		const input = control.getByRole( 'textbox', {
			name: 'Media query 1',
		} );

		await input.fill( condition );
		await input.press( 'Enter' );

		const postId = await editor.publishPost();

		// the condition is still readable after saving
		await page.reload();
		await editor.selectBlocks(
			editor.canvas.locator( '[data-type="core/paragraph"]' )
		);

		const savedControl = getViewportControl(
			await openVisibilityPanel( page, editor )
		);

		await expect( savedControl.getByLabel( 'Media query 1' ) ).toHaveValue(
			condition
		);

		const { context: visitorContext, page: visitor } =
			await anonymousContext( browser );

		await visitor.goto( `/?p=${ postId }` );

		const paragraph = visitor.getByText( 'Comparison probe' );

		await visitor.setViewportSize( { width: 1280, height: 800 } );
		await expect( paragraph ).toBeHidden();

		await visitor.setViewportSize( { width: 600, height: 800 } );
		await expect( paragraph ).toBeVisible();

		await visitorContext.close();
		await context.close();
		await requestUtils.deleteAllUsers();
	} );
} );
