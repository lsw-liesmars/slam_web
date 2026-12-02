# 在线点云展示

首次打开时，左侧「默认 topic」预填 `/aft_pgo_path_0`，首页订阅该轨迹。其下方的「默认坐标系」预填 `camera_init`。点击「应用」会保存这两个默认值，修改默认话题会切换第一张地图对应列的话题。每张地图可以在标题栏添加和切换多条话题。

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
| PGO 地图 | `/aft_pgo_map_0`、`/aft_pgo_map_1`、`/aft_pgo_map_2` | `/aft_pgo_path_0`、`/aft_pgo_path_1`、`/aft_pgo_path_2` | SC-PGO 加里程计和点云输入 |

现有的 `data1.bag` 包含 `/robot_0/full_cloud`（`body` 坐标系）和 `/robot_0/odom`，适合 SC-PGO 回放。它缺少供 FAST-LIO2 重新跑前端的原始 LiDAR、IMU，也未录制 `/cloud_registered`。本工作区 FAST-LIO2 的 `/Laser_map` 发布默认关闭。

左侧栏从上到下是 ROS 连接状态、「＋ 新增地图」、默认 topic、默认坐标系。点击连接状态可打开 ROS 设置。左侧栏可收起或展开，地图工作区随之调整宽度，同一行的地图按原比例缩放。话题下拉框从 `/rosapi/topics` 获取 `sensor_msgs/PointCloud2` 和 `nav_msgs/Path` 话题，也支持在对应列手动输入话题名称。首张地图铺满工作区的宽度和可视高度。新增地图时，同行地图重新均分可用宽度，已有地图保留高度，新地图使用整屏可用高度。拖动地图右下角可调整宽高。按住 Ctrl 拖动时只调整高度。同行放不下的地图会自动换行，双击右下角可恢复自动尺寸。

点击地图标题栏的「＋」会新增一行等宽的下拉框，左侧选择点云，右侧选择轨迹。要叠加三组 PGO 结果，可以每行选择一对点云和轨迹。地图可以独立切换 BEV。3D 视图支持左键旋转、右键平移和滚轮缩放。BEV 沿 Z 轴正交俯视，支持左键平移、右键横向拖动旋转和滚轮缩放。BEV 和自由视角分别保留各自的旋转、平移和缩放，来回切换时会恢复。地图下方每个 topic 的折叠标题可直接调整样式、轨迹显示和导出原始数据。FAST-LIO2 的轨迹由 `publish/path_en` 控制，`vlp16.yaml` 已开启。

点击「＋」与「BEV」之间的「悬浮地图」，可让当前地图浮在网页内容上方。多张地图可同时悬浮，打开时会错开位置，点击某个浮窗可将它提到其他浮窗前面。按住浮窗中画布以外的空白处或标题栏的拖动按钮可移动浮窗，拖动右下角可调整大小。点击「恢复到工作区」可将该地图放回原布局。

## 本地文件预览

从文件管理器把 `.pcd` 或 `.ply` 点云、`.txt` 轨迹拖到网页任意位置，即可打开独立预览浮窗。一次拖入多个文件时会按文件坐标叠加到同一个浮窗，叠加前请确认数据使用同一坐标系。拖动标题栏可移动浮窗，拖动右下角可调整大小，也可以切换 BEV。文件在浏览器本地读取，断开 ROS 后也能预览。

PCD 支持 ASCII、二进制和压缩二进制。PLY 1.0 支持 ASCII、小端二进制和大端二进制，带面的 PLY 文件也按 XYZ 顶点预览。点云按 Z 高度着色，同一浮窗的点云共享显示上限，超出时进行体素降采样。TXT 支持每行 `x y z`，或网页导出和 TUM 使用的 `timestamp x y z qx qy qz qw`，列之间可以用空白或逗号分隔。用 `#` 开头的注释行会被跳过。

## 地图显示与导出

地图下方可以设置点云上限、坐标系和网格。坐标系初始使用左栏的默认值，可单独修改，清空后恢复默认。地图只绘制坐标系匹配的点云和轨迹，详情中可查看消息的坐标系。

「点云颜色」可选择 Z 高度或固定颜色。Z 色带在点云颜色弹窗中显示，默认范围为 −1～8 m，超出范围使用两端颜色，手动应用的色带范围会保存到浏览器。固定颜色可从调色盘选择，也可输入自定义色值。

地图右上角显示降采样后实际绘制的「当前地图点云」点数，以及保留的原始有效 XYZ 点总数。FAST-LIO2 逐帧累积，PGO 使用最近一份完整地图快照。所有点云共享同一张地图的显示上限。超出上限时对点云进行体素降采样。显示上限预设为 10 万到 100 万点，步长 10 万，默认 50 万点。「手动输入…」可以按点指定上限，回车或离开输入框时生效。点大小默认 1。断开连接后也可调整显示上限。点云解码、降采样和着色在后台线程运行。

「网格」旁的「保存原始点云」会将当前地图所有已选点云 topic 缓存的有效 XYZ 点合并为 `all_clouds.pcd`。导出保留原始坐标，包含坐标系不匹配的点云，并且不受显示上限影响。点云标题栏里的同名按钮可以单独导出该 topic。原始点云缓存在当前页面的内存中，刷新或关闭页面前可按需导出。

轨迹末端的 3D 箭头随最新位姿更新，圆锥尖端指向位姿的局部 +X 方向。缺少有效四元数时，末端显示为圆点。轨迹标题栏中的「保存原始轨迹」将该 topic 最新消息中的位姿导出为 TXT。每行对应一个位姿，依次为 ROS 时间戳（秒）、XYZ 位置和 XYZW 四元数。缺失数值记为 `nan`。

使用 `npm run build` 进行 TypeScript 检查并构建。
