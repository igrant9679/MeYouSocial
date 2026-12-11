<?php
/**
 * Plugin Name:       Publisher SEO fields
 * Description:       Lets MeYouSocial Publisher set an article's SEO title, meta description, canonical address and share card on a site that runs Squirrly SEO. Squirrly keeps its own fields where other apps can't write them, so this plugin gives Publisher seven fields of its own and has Squirrly print them.
 * Version:           1.0.0
 * Requires at least: 5.8
 * Requires PHP:      7.2
 * Author:            MeYouSocial
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       publisher-seo-fields
 *
 * How it works
 * - Seven post meta fields are registered for the REST API, readable and
 *   writable only by someone who may edit the post (the account Publisher
 *   connects as). Publisher's Website page, with "SEO plugin: Squirrly SEO",
 *   sends these names and reads them back after every publish.
 * - On a post's page, Squirrly's own filters are given Publisher's values when
 *   the post has them. Only what Squirrly already prints is changed: a part of
 *   the head Squirrly is set not to print (its title, its Open Graph tags…)
 *   stays off. Posts Publisher didn't write are untouched.
 * - GET /wp-json/publisher-seo/v1/status says the plugin is here, its version
 *   and whether Squirrly is active. It holds nothing private.
 *
 * Source: the MeYouSocial Publisher repository, wordpress/publisher-seo-fields.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'PUBLISHER_SEO_FIELDS_VERSION', '1.0.0' );

/**
 * Publisher's names for the fields => the post meta keys this plugin registers.
 * ⚠ Publisher's src/lib/seo-plugins.ts (the Squirrly map) uses these keys: change both together.
 *
 * @return array<string, string>
 */
function publisher_seo_fields_keys() {
	return array(
		'title'         => '_publisher_seo_title',
		'description'   => '_publisher_seo_description',
		'focusKeyword'  => '_publisher_seo_focus_keyword',
		'canonical'     => '_publisher_seo_canonical',
		'ogTitle'       => '_publisher_seo_og_title',
		'ogDescription' => '_publisher_seo_og_description',
		'ogImage'       => '_publisher_seo_og_image',
	);
}

/**
 * Register the fields for posts, readable and writable over the REST API by
 * anyone who may edit the post.
 */
function publisher_seo_fields_register() {
	foreach ( publisher_seo_fields_keys() as $field => $key ) {
		$is_url = ( 'canonical' === $field || 'ogImage' === $field );
		register_post_meta(
			'post',
			$key,
			array(
				'type'              => 'string',
				'single'            => true,
				'show_in_rest'      => true,
				'sanitize_callback' => $is_url ? 'publisher_seo_fields_clean_url' : 'publisher_seo_fields_clean_text',
				'auth_callback'     => 'publisher_seo_fields_can_edit',
			)
		);
	}
}
add_action( 'init', 'publisher_seo_fields_register' );

/**
 * @param mixed $value The value sent.
 * @return string One line of plain text.
 */
function publisher_seo_fields_clean_text( $value ) {
	return sanitize_text_field( is_scalar( $value ) ? (string) $value : '' );
}

/**
 * @param mixed $value The value sent.
 * @return string An http(s) address, or nothing.
 */
function publisher_seo_fields_clean_url( $value ) {
	return esc_url_raw( trim( is_scalar( $value ) ? (string) $value : '' ), array( 'http', 'https' ) );
}

/**
 * @param bool   $allowed  WordPress's answer so far.
 * @param string $meta_key The field.
 * @param int    $post_id  The post.
 * @return bool Whether this user may write the field on this post.
 */
function publisher_seo_fields_can_edit( $allowed, $meta_key, $post_id ) {
	return current_user_can( 'edit_post', (int) $post_id );
}

/**
 * Keep the fields out of REST answers to anyone who may not edit the post: the
 * focus keyword is never printed on the page, and none of them is a reader's
 * business before Squirrly prints it (registered meta is in every answer otherwise).
 *
 * @param WP_REST_Response $response The answer about a post.
 * @param WP_Post          $post     The post.
 * @return WP_REST_Response
 */
function publisher_seo_fields_hide_from_readers( $response, $post ) {
	if ( ! ( $response instanceof WP_REST_Response ) || ! ( $post instanceof WP_Post ) || current_user_can( 'edit_post', $post->ID ) ) {
		return $response;
	}
	$data = $response->get_data();
	if ( isset( $data['meta'] ) && is_array( $data['meta'] ) ) {
		foreach ( publisher_seo_fields_keys() as $key ) {
			unset( $data['meta'][ $key ] );
		}
		$response->set_data( $data );
	}
	return $response;
}
add_filter( 'rest_prepare_post', 'publisher_seo_fields_hide_from_readers', 10, 2 );

/**
 * The current post's value for one of Publisher's fields, on a post's own page only.
 *
 * @param string $field Publisher's name for the field.
 * @return string The value, or '' when the post has none.
 */
function publisher_seo_fields_value( $field ) {
	if ( is_admin() || ! is_singular( 'post' ) ) {
		return '';
	}
	$keys    = publisher_seo_fields_keys();
	$post_id = (int) get_queried_object_id();
	if ( ! $post_id || ! isset( $keys[ $field ] ) ) {
		return '';
	}
	$value = get_post_meta( $post_id, $keys[ $field ], true );
	return is_string( $value ) ? trim( $value ) : '';
}

/**
 * The first of the fields that has a value.
 *
 * @param string ...$fields Publisher's names, in order.
 * @return string
 */
function publisher_seo_fields_first( ...$fields ) {
	foreach ( $fields as $field ) {
		$value = publisher_seo_fields_value( $field );
		if ( '' !== $value ) {
			return $value;
		}
	}
	return '';
}

/*
 * Squirrly builds each part of the head through a filter that starts from false:
 * its own value at priority 10, then cleaned (98) and turned into HTML (99). A
 * part Squirrly is set not to print stays false, so these change only a value
 * that is already there (a string, or the array of tags), at priority 50.
 */

/**
 * @param string|false $title Squirrly's title.
 * @return string|false
 */
function publisher_seo_fields_title( $title ) {
	$value = publisher_seo_fields_value( 'title' );
	return ( is_string( $title ) && '' !== $value ) ? $value : $title;
}
add_filter( 'sq_title', 'publisher_seo_fields_title', 50 );

/**
 * @param string|false $description Squirrly's meta description.
 * @return string|false
 */
function publisher_seo_fields_description( $description ) {
	$value = publisher_seo_fields_value( 'description' );
	return ( is_string( $description ) && '' !== $value ) ? $value : $description;
}
add_filter( 'sq_description', 'publisher_seo_fields_description', 50 );

/**
 * @param string|false $canonical Squirrly's canonical address.
 * @return string|false
 */
function publisher_seo_fields_canonical( $canonical ) {
	$value = publisher_seo_fields_value( 'canonical' );
	return ( is_string( $canonical ) && '' !== $value ) ? esc_url( $value ) : $canonical;
}
add_filter( 'sq_canonical', 'publisher_seo_fields_canonical', 50 );

/**
 * The width and height of a picture in the media library, when it is one.
 *
 * @param string $url The picture's address.
 * @return array{0:int,1:int}|null
 */
function publisher_seo_fields_image_size( $url ) {
	$id = attachment_url_to_postid( $url );
	if ( ! $id ) {
		return null;
	}
	$src = wp_get_attachment_image_src( $id, 'full' );
	return ( is_array( $src ) && ! empty( $src[1] ) && ! empty( $src[2] ) ) ? array( (int) $src[1], (int) $src[2] ) : null;
}

/**
 * @param array<string, mixed>|false $og Squirrly's Open Graph tags.
 * @return array<string, mixed>|false
 */
function publisher_seo_fields_open_graph( $og ) {
	if ( ! is_array( $og ) || empty( $og ) ) {
		return $og;
	}
	$title       = publisher_seo_fields_first( 'ogTitle', 'title' );
	$description = publisher_seo_fields_first( 'ogDescription', 'description' );
	$image       = publisher_seo_fields_value( 'ogImage' );
	if ( '' !== $title ) {
		$og['og:title'] = $title;
	}
	if ( '' !== $description ) {
		$og['og:description'] = $description;
	}
	if ( '' !== $image ) {
		// The size and type Squirrly printed described its own picture.
		unset( $og['og:image:width'], $og['og:image:height'], $og['og:image:type'], $og['og:image:alt'] );
		$og['og:image'] = $image;
		$size           = publisher_seo_fields_image_size( $image );
		if ( $size ) {
			$og['og:image:width']  = $size[0];
			$og['og:image:height'] = $size[1];
		}
		$type = wp_check_filetype( (string) strtok( $image, '?#' ) );
		if ( ! empty( $type['type'] ) ) {
			$og['og:image:type'] = $type['type'];
		}
	}
	return $og;
}
add_filter( 'sq_open_graph', 'publisher_seo_fields_open_graph', 50 );

/**
 * @param array<string, mixed>|false $tw Squirrly's X (Twitter) card tags.
 * @return array<string, mixed>|false
 */
function publisher_seo_fields_twitter_card( $tw ) {
	if ( ! is_array( $tw ) || empty( $tw ) ) {
		return $tw;
	}
	$title       = publisher_seo_fields_first( 'ogTitle', 'title' );
	$description = publisher_seo_fields_first( 'ogDescription', 'description' );
	$image       = publisher_seo_fields_value( 'ogImage' );
	if ( '' !== $title ) {
		$tw['twitter:title'] = $title;
	}
	if ( '' !== $description ) {
		$tw['twitter:description'] = $description;
	}
	if ( '' !== $image ) {
		unset( $tw['twitter:image:alt'] );
		$tw['twitter:image'] = $image;
	}
	return $tw;
}
add_filter( 'sq_twitter_card', 'publisher_seo_fields_twitter_card', 50 );

/**
 * GET /wp-json/publisher-seo/v1/status — Publisher reads this to know the plugin is installed.
 */
function publisher_seo_fields_routes() {
	register_rest_route(
		'publisher-seo/v1',
		'/status',
		array(
			'methods'             => 'GET',
			'permission_callback' => '__return_true',
			'callback'            => 'publisher_seo_fields_status',
		)
	);
}
add_action( 'rest_api_init', 'publisher_seo_fields_routes' );

/**
 * @return array{plugin:string,version:string,squirrly:bool,fields:array<string,string>}
 */
function publisher_seo_fields_status() {
	return array(
		'plugin'   => 'publisher-seo-fields',
		'version'  => PUBLISHER_SEO_FIELDS_VERSION,
		'squirrly' => defined( 'SQ_VERSION' ),
		'fields'   => publisher_seo_fields_keys(),
	);
}
