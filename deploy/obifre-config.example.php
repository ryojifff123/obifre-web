<?php
// Merge these settings into the existing config outside the public web root.
return [
    'host' => 'YOUR_CONOHA_MYSQL_HOST',
    'port' => 3306,
    'database' => 'hi325_obifre',
    'username' => 'YOUR_MYSQL_USER',
    'password' => 'YOUR_MYSQL_PASSWORD',
    'access_hashes' => [
        'board' => 'PASTE_PASSWORD_HASH_FOR_TEAM',
        'flight' => 'PASTE_PASSWORD_HASH_FOR_FLIGHT',
        'admin' => 'PASTE_PASSWORD_HASH_FOR_ADMIN',
    ],
    'login_rate_dir' => '/absolute/private/path/login-rate',
    'native_origins' => ['capacitor://localhost', 'https://localhost'],
    'navlog_sync_secret' => 'SET_A_RANDOM_SECRET_OF_AT_LEAST_32_CHARACTERS',
    'writes_enabled' => false,
];
