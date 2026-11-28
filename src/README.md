# MRDR-SLAM 3D 点云 Demo

浏览器通过 ROS 1 的 `rosbridge_websocket` 订阅 `sensor_msgs/PointCloud2`。默认显示 S3E Playground 2 的 `/robot_0/full_cloud`，可切换到 `multirobotPGO` 发布的 `/aft_pgo_map_0`。两种数据源各自按消息更新 3D 点云。

## 启动

1. 按你的现有流程启动 ROS 1 的 SLAM 节点。在**同一 ROS 1 主节点**下另开一个终端启动 rosbridge。

   ```bash
   PATH="/usr/bin:/bin:$PATH" roslaunch rosbridge_server rosbridge_websocket.launch
   ```

   命令临时优先使用系统 Python，避免 Conda 环境下 ROS 节点无法导入系统安装的 PyYAML。同机运行时可以加上 `address:=127.0.0.1`。

   如果环境里没有 `rosbridge_server`，先安装当前 ROS 1 发行版对应的 `rosbridge-suite`。若 ROS 1 在容器内运行，确保浏览器所在机器能访问容器的 WebSocket 端口 `9090`，例如在启动容器时把它映射到本机。页面右侧可修改地址。

2. 在网页项目目录启动 Vite。推荐 Node.js 22.12 或以上。

   ```bash
   cd ~/ros1_ws/web_ws/src
   npm ci
   npm run dev
   ```

   打开终端提示的本地地址，默认是 `http://127.0.0.1:5173`。页面自动连接 `ws://127.0.0.1:9090`。

3. 在原 ROS 1 工作区回放。回放点云也可以在只开 rosbridge 和 rosbag 时直接查看。要看 PGO 地图，请同时运行你的 SLAM launch。

   ```bash
   cd ~/ros1_ws/mrdr_slam_ws
   rosbag play bags/S3E_Playground_2/data1.bag
   ```

## 使用

- 左键拖动旋转，右键拖动平移，滚轮缩放。点击「适配视野」可以重新对准当前点云。
- 色彩按当前消息内的 Z 坐标着色，蓝色低、绿色高。网页直接使用消息坐标和坐标系标识。本 Demo 的输入点云来自 bag，地图点云来自 PGO。
- 回放结束后页面保留最后一帧，并显示点云已停止更新。每条消息最多采样 20 万个点绘制，右侧分别标出收到的点数和显示点数。
- 已连接但没有点云时，可在 ROS 1 终端用 `rostopic hz /robot_0/full_cloud` 检查当前回放。切到 PGO 地图时检查 `rostopic hz /aft_pgo_map_0`。

使用 `npm run build` 进行 TypeScript 检查并构建生产包。
