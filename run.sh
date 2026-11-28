#!/usr/bin/env bash

container=${1:-ros_noetic_nvidia}
if ! container_running=$(docker inspect --type container --format '{{.State.Running}}' "$container"); then
    exit 1
fi
if [[ $container_running != true ]]; then
    printf '请先启动 Docker 容器 %s。\n' "$container" >&2
    exit 1
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/src" || exit 1
if ! command -v npm >/dev/null; then
    printf '宿主机找不到 npm，请先加载 Node.js 环境。\n' >&2
    exit 1
fi

cleanup() {
    # 通知容器内的脚本结束这次启动的 roslaunch。
    if [[ -n ${bridge_stdin:-} ]]; then
        (printf '\n' >&"$bridge_stdin") 2>/dev/null || true
        exec {bridge_stdin}>&-
    fi
    if [[ -n ${web_pid:-} ]]; then
        kill -TERM -- "-$web_pid" 2>/dev/null || true
        wait "$web_pid" 2>/dev/null || true
    fi
    if [[ -n ${bridge_pid:-} ]]; then
        wait "$bridge_pid" 2>/dev/null || true
    fi
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

exec {bridge_stdin}> >(
    exec setsid docker exec -i --workdir /workspace/mrdr_slam_ws "$container" bash -c '
        source /opt/ros/noetic/setup.bash || exit
        if [[ -f devel/setup.bash ]]; then
            source devel/setup.bash || exit
        fi

        PATH="/usr/bin:/bin:$PATH" roslaunch rosbridge_server rosbridge_websocket.launch address:=127.0.0.1 </dev/null &
        launch_pid=$!
        (
            IFS= read -r
            kill -TERM "$launch_pid" 2>/dev/null
        ) <&0 &
        stdin_watcher=$!
        trap '\''kill "$stdin_watcher" 2>/dev/null; wait "$stdin_watcher" 2>/dev/null'\'' EXIT
        wait "$launch_pid"
    '
)
bridge_pid=$!

# 让 npm 和它启动的 Vite 处于同一个独立的进程组。
set -m
npm run dev </dev/null {bridge_stdin}>&- &
web_pid=$!
set +m

while kill -0 "$bridge_pid" 2>/dev/null && kill -0 "$web_pid" 2>/dev/null; do
    sleep 0.2
done
if kill -0 "$bridge_pid" 2>/dev/null; then
    wait "$web_pid"
else
    wait "$bridge_pid"
fi
