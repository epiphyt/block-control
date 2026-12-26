/**
 * The inline formatting for screen reader text on the frontend.
 *
 * The class is added by the HTML API of WordPress, which is not available in
 * the unit tests.
 */
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

const { anonymousContext, paragraphMarkup } = require( '../utils' );

const FORMAT_CLASS = 'block-control__screen-reader-text';
const THEME_CLASS = 'screen-reader-text';

/**
 * Harmless markup whose text looks like a class attribute.
 *
 * If it is rewritten without respecting attribute boundaries, the text of the
 * second title turns into an event handler attribute.
 *
 * @type {string}
 */
const ATTRIBUTE_BREAKOUT =
	`<abbr title="probe class=">${ FORMAT_CLASS }</abbr> ` +
	'<abbr title=" onmouseover=void(0) ">probe</abbr>';

/**
 * Get the attributes of all abbreviations within an element.
 *
 * @param	{import('@playwright/test').Locator}	locator The element to search in
 * @return	{Promise<object[]>} The attributes of each abbreviation
 */
const getAbbrAttributes = ( locator ) =>
	locator
		.locator( 'abbr' )
		.evaluateAll( ( elements ) =>
			elements.map( ( element ) =>
				Object.fromEntries(
					[ ...element.attributes ].map( ( { name, value } ) => [
						name,
						value,
					] )
				)
			)
		);

const UNTOUCHED_ATTRIBUTES = [
	{ title: 'probe class=' },
	{ title: ' onmouseover=void(0) ' },
];

test.describe( 'Screen reader text', () => {
	test.afterEach( async ( { requestUtils } ) => {
		await requestUtils.deleteAllComments();
		await requestUtils.deleteAllPosts();
	} );

	test( 'the theme class is added once, regardless of quotes, other classes and nesting', async ( {
		page,
		requestUtils,
	} ) => {
		const paragraph = paragraphMarkup(
			{},
			`<span class="${ FORMAT_CLASS }">one</span>` +
				`<span class='${ FORMAT_CLASS }'>two</span>` +
				`<span class="intro ${ FORMAT_CLASS } outro">three</span>`
		);
		// nested blocks are filtered again as part of their parent
		const post = await requestUtils.createPost( {
			content:
				'<!-- wp:group -->\n<div class="wp-block-group">' +
				paragraph +
				'</div>\n<!-- /wp:group -->',
			status: 'publish',
			title: 'Screen reader text',
		} );

		await page.goto( post.link );

		const classes = await page
			.locator( `span.${ FORMAT_CLASS }` )
			.evaluateAll( ( elements ) =>
				elements.map( ( element ) => element.className )
			);

		expect( classes ).toEqual( [
			`${ FORMAT_CLASS } ${ THEME_CLASS }`,
			`${ FORMAT_CLASS } ${ THEME_CLASS }`,
			`intro ${ FORMAT_CLASS } outro ${ THEME_CLASS }`,
		] );
	} );

	test( 'text in a post cannot break out of an attribute', async ( {
		page,
		requestUtils,
	} ) => {
		const post = await requestUtils.createPost( {
			content: paragraphMarkup( {}, ATTRIBUTE_BREAKOUT ),
			status: 'publish',
			title: 'Post attribute breakout',
		} );

		await page.goto( post.link );

		expect(
			await getAbbrAttributes( page.locator( '.wp-block-post-content' ) )
		).toEqual( UNTOUCHED_ATTRIBUTES );
	} );

	test( 'text in a comment cannot break out of an attribute', async ( {
		browser,
		requestUtils,
	} ) => {
		const post = await requestUtils.createPost( {
			comment_status: 'open',
			content: paragraphMarkup( {}, 'Post content' ),
			status: 'publish',
			title: 'Comment attribute breakout',
		} );

		await requestUtils.createComment( {
			content: ATTRIBUTE_BREAKOUT,
			post: post.id,
		} );

		const { context, page } = await anonymousContext( browser );

		await page.goto( post.link );

		expect(
			await getAbbrAttributes(
				page.locator( '.wp-block-comment-content' )
			)
		).toEqual( UNTOUCHED_ATTRIBUTES );

		await context.close();
	} );
} );
