<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'cloudinary' => [
        'cloud_name' => env('CLOUDINARY_CLOUD_NAME'),
        'api_key'    => env('CLOUDINARY_API_KEY'),
        'api_secret' => env('CLOUDINARY_SECRET_KEY') ?: env('CLOUDINARY_API_SECRET'),
        'folder'     => env('CLOUDINARY_FOLDER', 'lapor-sadhar/laporan'),
    ],

    'gemini' => [
        'api_key'               => env('GEMINI_API_KEY'),
        'model'                 => env('GEMINI_MODEL', 'gemini-3.5-flash-lite'),
        'base_url'              => env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta'),
        'timeout'               => (int) env('GEMINI_TIMEOUT', 20),
        'similarity_enabled'    => filter_var(env('GEMINI_SIMILARITY_ENABLED', true), FILTER_VALIDATE_BOOLEAN),
        'similarity_threshold'  => (float) env('GEMINI_SIMILARITY_THRESHOLD', 0.75),
        'candidate_window_days' => (int) env('GEMINI_SIMILARITY_WINDOW_DAYS', 14),
        'max_candidates'        => (int) env('GEMINI_SIMILARITY_MAX_CANDIDATES', 10),
        'max_photos_per_report' => (int) env('GEMINI_SIMILARITY_MAX_PHOTOS', 2),
    ],

];
