#!/usr/bin/env bash

cd -- "$(dirname -- "${BASH_SOURCE[0]}")" || exit 1

if (exec 3<>/dev/tcp/127.0.0.1/5173) 2>/dev/null; then
    printf '端口 5173 已被占用，请先停止占用该端口的服务。\n' >&2
    exit 1
fi

cleanup() {
    if [[ -n ${ros_pid:-} ]]; then
        kill -TERM "$ros_pid" 2>/dev/null || true
        wait "$ros_pid" 2>/dev/null || true
    fi
    if [[ -n ${web_pid:-} ]]; then
        kill -TERM "$web_pid" 2>/dev/null || true
        wait "$web_pid" 2>/dev/null || true
    fi
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

./run.sh &
web_pid=$!

deadline=$((SECONDS + 30))
while kill -0 "$web_pid" 2>/dev/null; do
    if curl --noproxy '*' --fail --silent --max-time 1 --output /dev/null http://127.0.0.1:5173/; then
        break
    fi
    if ((SECONDS >= deadline)); then
        printf '等待网页服务启动超时。\n' >&2
        exit 1
    fi
    sleep 0.2
done
if ! kill -0 "$web_pid" 2>/dev/null; then
    wait "$web_pid"
    exit $?
fi

./run-ros.sh "$@" &
ros_pid=$!

while kill -0 "$web_pid" 2>/dev/null && kill -0 "$ros_pid" 2>/dev/null; do
    sleep 0.2
done
if kill -0 "$web_pid" 2>/dev/null; then
    wait "$ros_pid"
else
    wait "$web_pid"
fi
