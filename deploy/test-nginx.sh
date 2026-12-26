#!/bin/sh
# Check the production template in a private prefix with an ephemeral certificate.
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/logs"
openssl req -x509 -nodes -days 1 -newkey rsa:2048 -subj /CN=transplan.example.org \
    -keyout "$tmp/privkey.pem" -out "$tmp/fullchain.pem" 2>/dev/null
{
    echo 'events {}'
    echo 'http {'
    for module in client_body proxy fastcgi scgi uwsgi; do echo "${module}_temp_path $tmp/$module;"; done
    sed -e "s|/etc/letsencrypt/live/transplan.example.org|$tmp|g" \
        -e "s/listen 80;/listen 127.0.0.1:18080;/" -e "s/listen 443 ssl;/listen 127.0.0.1:18443 ssl;/" \
        -e "s|/var/log/nginx|$tmp/logs|g" deploy/nginx.conf
    echo '}'
} > "$tmp/nginx.conf"
nginx -t -p "$tmp/" -c "$tmp/nginx.conf" -g "pid $tmp/nginx.pid; error_log $tmp/logs/error.log;"
