#!/usr/bin/env bash

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/src" || exit 1
if ! command -v npm >/dev/null; then
    printf '宿主机找不到 npm，请先加载 Node.js 环境。\n' >&2
    exit 1
fi

cleanup() {
    if [[ -n ${web_pid:-} ]]; then
        kill -TERM -- "-$web_pid" 2>/dev/null || true
        wait "$web_pid" 2>/dev/null || true
    fi
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# 让 npm 和它启动的 Vite 处于同一个独立的进程组。
set -m
npm run dev -- --port 5173 --strictPort </dev/null &
web_pid=$!
set +m

wait "$web_pid"
