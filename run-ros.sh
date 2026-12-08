#!/usr/bin/env bash

container=${1:-ros_noetic_nvidia}
if ! container_running=$(docker inspect --type container --format '{{.State.Running}}' "$container"); then
    exit 1
fi
if [[ $container_running != true ]]; then
    printf '请先启动 Docker 容器 %s。\n' "$container" >&2
    exit 1
fi

cleanup() {
    if [[ -n ${mode_pid:-} ]]; then
        kill -TERM "$mode_pid" 2>/dev/null || true
        wait "$mode_pid" 2>/dev/null || true
    fi
    if [[ -n ${bridge_stdin:-} ]]; then
        # 通知容器内的脚本结束这次启动的 roslaunch。
        (printf '\n' >&"$bridge_stdin") 2>/dev/null || true
        exec {bridge_stdin}>&-
    fi
    if [[ -n ${bridge_pid:-} ]]; then
        wait "$bridge_pid" 2>/dev/null || true
    fi
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# 这条 HTTP 连接关闭时，网页自动回到文件预览模式。
exec {mode_stdout}< <(
    exec setsid curl --noproxy '*' --fail --silent --show-error --no-buffer --request POST \
        --header 'X-Enable-ROS: 1' http://127.0.0.1:5173/__ros_mode
)
mode_pid=$!
if ! IFS= read -r -t 5 mode_status <&"$mode_stdout" || [[ $mode_status != ready ]]; then
    printf '无法启用 ROS 模式。请确认 ./run.sh 已启动，且没有其他 ./run-ros.sh 正在运行。\n' >&2
    exit 1
fi
exec {mode_stdout}<&-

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

while kill -0 "$bridge_pid" 2>/dev/null && kill -0 "$mode_pid" 2>/dev/null; do
    sleep 0.2
done
if kill -0 "$bridge_pid" 2>/dev/null; then
    wait "$mode_pid"
else
    wait "$bridge_pid"
fi
