# MRDR-SLAM 3D 点云 Demo

首次打开时，左侧「默认 topic」预填 `/aft_pgo_path_0`，首页同时显示该轨迹和配对的 `/aft_pgo_map_0` 点云。修改默认话题并点击「应用」会切换第一张地图，并保存到浏览器供下次打开时使用。每张地图也可以在标题栏独立切换话题。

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

点击右侧「＋ 新增地图」添加空白地图。ROS 连接设置也在右侧。左右侧栏可独立收起或展开，地图工作区随之调整宽度，同一行的地图按原比例缩放。话题下拉框从 `/rosapi/topics` 获取 `sensor_msgs/PointCloud2` 和 `nav_msgs/Path` 话题，也支持手动输入。首张地图铺满工作区的宽度和可视高度。新增地图时，同行地图重新均分可用宽度，已有地图保留高度，新地图使用整屏可用高度。拖动地图右下角可调整宽高。同行放不下的地图会自动换行，双击右下角可恢复自动尺寸。

每张地图支持适配视野和独立切换 BEV。3D 视图支持左键旋转、右键平移和滚轮缩放。BEV 沿 Z 轴正交俯视，支持左键平移、右键横向拖动旋转和滚轮缩放。BEV 和自由视角分别保留各自的旋转、平移和缩放，来回切换时会恢复。轨迹默认显示，可在地图底部切换，并通过「轨迹样式」设置线宽和颜色。FAST-LIO2 的轨迹由 `publish/path_en` 控制，`vlp16.yaml` 已开启。点云和轨迹需要使用相同坐标系。

「点云颜色」可选择 Z 高度或固定颜色。Z 色带在点云颜色弹窗中显示，默认范围为 −1～8 m，超出范围使用两端颜色，手动应用的色带范围会保存到浏览器。固定颜色可从调色盘选择，也可输入自定义色值。

地图控制栏的「运行时长」从当前话题收到第一条点云或轨迹消息开始计时，显示为时:分:秒。切换话题会重新计时。

「收到点数」是最近一条点云消息的总点数（`width × height`）。「原始点数」是当前数据源在浏览器会话中保留的有效 XYZ 点数。FAST-LIO2 逐帧累积，PGO 使用最近一份完整地图快照。点数在显示上限以内时原样绘制，超过上限时逐轮增大体素，并从每个体素选取一个原始点，直到显示点数在上限以内。每张地图的显示上限可从 10 万到 100 万点选择，步长 10 万，默认 50 万点。点大小默认 1。断开连接后也可调整显示上限。点云解码、降采样和着色在后台线程运行。

点击「保存原始点云（PCD）」可把当前数据源保留的全部 XYZ 点导出为二进制 PCD。原始点云缓存在当前页面的内存中，刷新或关闭页面前可按需导出。PCD 仅包含 XYZ 坐标。

使用 `npm run build` 进行 TypeScript 检查并构建。
