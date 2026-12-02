#!/bin/sh
# Sehat = API, web, dan admin menjawab di dalam container.
/usr/local/bin/frosmart healthcheck || exit 1
wget -q -O /dev/null -T 3 http://127.0.0.1:13000/ || exit 1
wget -q -O /dev/null -T 3 http://127.0.0.1:13001/admin/login || exit 1
