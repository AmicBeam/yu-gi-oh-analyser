# 7911 人机部署包

12 月 4 日的三个在用人机运行包取自 7911。Windows 解压到独立目录，使用与线上兼容的 SRVPro2、Node.js 24 和 `koishipro-core.js` 1.5.5。卡库、Lua、禁限表和超先行 30.2 在共用资源包内。部署时配置 SRVPro2 指向解压的 `ygopro` 目录。端口和 Windows 路径按目标机填写。

| 文件 | 内容 |
| --- | --- |
| [双子](twins-7911-20261204.zip) | 双子2的 WindBot、牌表、卡库、权重和 SRVPro2 preload。点名 `/ai 双子`，牌组键为 `Twins2`。 |
| [亚马逊](amazoness-7911-20261204.zip) | 正式卡号版牌表、AmazonessSeat、WindBot、QuickJS 权重、卡库、DLL 和路由 hook。 |
| [海海海](sea-7911-20261204.zip) | 正式卡号版牌表、Node 执行器、连续展开权重、模型和路由 hook。 |
| [共用 YGOPro 资源](ygopro-7911-20261204.zip) | 12 月 4 日上线的卡库、规则脚本、禁限表、自定义双子扩展和超先行 30.2。 |

## 接入现有 SRVPro2

- 将 [7911 人机名单](7911-bots.json) 用作 `windbotBotlist`。双子运行包内的 `windbot` 作为 WindBot 工作目录，以 `ServerMode=true ServerBind=127.0.0.1 ServerPort=2399` 启动，并让 SRVPro2 的 `windbotEndpoint` 指向该端口。启动 SRVPro2 时加载包内的 `preload/preload.cjs`。
- 亚马逊用 `AMAZONESS_LIVE_CONFIG` 指向 [配置样例](amazon-runtime.example.json)，通过 SRVPro2 加载包内的 `amazon-hook.cjs`。填入 SRVPro2 根路径、实际游戏端口和解压的 `runtime` 路径。
- 海海海用 `SEA_LIVE_CONFIG` 指向 [配置样例](sea-runtime.example.json)，通过 SRVPro2 加载包内的 `bundle/ygo-windbot/sea/srvpro-hook.cjs`。让 `data` 指向共用的 `ygopro` 目录，`continuation` 指向包内的 `continuation-v1.json`。
- 亚马逊和海海海的回环健康检查端口分别为 2402 和 2404，路径均为 `/healthz`。Git 中的归档移除了已停用的双子1牌表及 WindBot 注册。线上 7911 的点名已经使用双子2。

归档版「双子」已在隔离 SRVPro2 中完成点名和测试对局。[双子验证](twins-archive-verified.json)

亚马逊归档版已在 Windows 启动，`/healthz` 返回 HTTP 200。[健康检查记录](seat-archive-verified.json)

压缩包指纹见 [SHA256SUMS](SHA256SUMS)。12 月 4 日的线上对局见 [切换和验收记录](../7911-resource-upgrade-20261204/README.md)。
