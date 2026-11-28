# MRDR-SLAM 3D 点云 Demo

打开后默认订阅 FAST-LIO2 的 `/cloud_registered`。工作区里的 FAST-LIO2 已经将这路逐帧扫描变换到 `camera_init`，网页累积收到的世界坐标扫描，并按固定的 Z 高度范围着色。

## 启动

1. 在 ROS 1 Noetic 环境启动 rosbridge。rosbridge 和点云发布节点需要连接到同一个 ROS master。

   ```bash
   PATH="/usr/bin:/bin:$PATH" roslaunch rosbridge_server rosbridge_websocket.launch address:=127.0.0.1
   ```

   同机运行使用回环地址。如果 ROS 1 放在桥接网络的容器中运行，需绑定容器可访问的地址并映射 9090 端口。网页可修改 WebSocket 地址。若缺少 rosbridge，请在 Noetic 环境安装 `ros-noetic-rosbridge-suite`。

2. 启动网页。推荐 Node.js 22.12 或以上。

   ```bash
   cd ~/ros1_ws/web_ws/src
   npm ci
   npm run dev
   ```

   打开 `http://127.0.0.1:5173`，默认连接 `ws://127.0.0.1:9090`。

3. 启动与传感器匹配的 FAST-LIO2 launch，再接入实时 LiDAR、IMU，或播放含对应原始话题的 ROS 1 bag。检查 launch 加载的 YAML 中 `common/lid_topic`、`common/imu_topic` 和 `publish/scan_publish_en`。

   ```bash
   rostopic hz /cloud_registered
   rostopic echo -n 1 /cloud_registered/header
   ```

   预期消息类型为 `sensor_msgs/PointCloud2`，本工作区 FAST-LIO2 的 `frame_id` 为 `camera_init`。如果 bag 已经录有 `/cloud_registered`，直接回放即可。

## 数据源

| 网页数据源 | 点云话题 | 轨迹话题（`nav_msgs/Path`） | 所需数据或节点 |
| --- | --- | --- | --- |
| FAST-LIO2 世界点云 | `/cloud_registered` | `/path` | FAST-LIO2 加原始 LiDAR、IMU，或播放录有这些输出的 bag |
| PGO 地图 | `/aft_pgo_map_0` | `/aft_pgo_path_0` | SC-PGO 加里程计和点云输入 |

现有的 `data1.bag` 包含 `/robot_0/full_cloud`（`body` 坐标系）和 `/robot_0/odom`，适合 SC-PGO 回放。它缺少供 FAST-LIO2 重新跑前端的原始 LiDAR、IMU，也未录制 `/cloud_registered`。本工作区 FAST-LIO2 的 `/Laser_map` 发布默认关闭。

视图支持左键旋转、右键平移、滚轮缩放，以及根据当前点云和可见轨迹适配视野。轨迹默认显示，可在视图下方切换。FAST-LIO2 的轨迹由 `publish/path_en` 控制，`vlp16.yaml` 已开启。点云和轨迹需要使用相同的坐标系。

固定色带默认为 −1～8 m，超出范围使用两端颜色。修改「Z 高度配色」并点击「应用」后，浏览器会保存该设置。

「收到点数」是最近一条点云消息的总点数（`width × height`）。「原始点数」是当前数据源在浏览器会话中保留的有效 XYZ 点数。FAST-LIO2 逐帧累积，PGO 使用最近一份完整地图快照。点数在显示上限以内时原样绘制，超过上限时逐轮增大体素，并从每个体素选取一个原始点，直到显示点数在上限以内。显示上限可选 5 万、10 万或 20 万点，默认 10 万点，断开连接后也可以调整。点云解码、降采样和着色在后台线程运行。

点击「保存原始点云（PCD）」可把当前数据源保留的全部 XYZ 点导出为二进制 PCD。原始点云缓存在当前页面的内存中，刷新或关闭页面前可按需导出。PCD 仅包含 XYZ 坐标。

使用 `npm run build` 进行 TypeScript 检查并构建。
