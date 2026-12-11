# 光与暗艮鬼 BO1 对拍基准

[baseline.ydk](baseline.ydk) 是 2026-12-10 对拍用的光与暗艮鬼牌表。包含三张《朽坏的祭仪要录》、三张水母和两张大义贼。[benchmark.cjs](benchmark.cjs) 提供对局入口和座位决策，[package-policy.cjs](package-policy.cjs) 提供卡轴决策权重。

## 复跑

从仓库根目录执行。需要 Node.js 22、游戏卡库 `cards.cdb` 和配套 Lua。下面固定了本机对拍使用的依赖版本。

```bash
runtime="$(mktemp -d)"
npm install --prefix "$runtime" --no-audit --no-fund koishipro-core.js@1.5.5 sql.js@1.14.1 ygopro-msg-encode@1.4.1
export NODE_PATH="$runtime/node_modules"
export YGO_CDB=/path/to/ygopro/cards.cdb
export YGO_SCRIPTS=/path/to/ygopro/script
export YGO_REFINED=both YGO_POWER_TACTICS=1 YGO_MAX_TURNS=88
node artifacts/sixty-gnki-challenge-20261210/benchmark.cjs direct 25 301184941 > gnki-direct.jsonl
```

`25` 是种子组数，每组双方交换座位打两局。默认用基准牌表自对拍。使用 `YGO_DECK` 指定候选牌表，使用 `YGO_GNKI_DECK` 覆盖基准牌表。

卡库缺少超先行卡时，可用 `YGO_OVERLAY_CDBS` 加载额外 CDB，分隔符取本机路径分隔符。`YGO_PREVIEW_SCRIPTS` 指向配套脚本目录，`YGO_PREVIEW_CDB` 可提供历史预览卡号。

## 发布版亚马逊对拍

把模式换为 `release-paired` 并令 `YGO_REFINED=candidate`。此模式依赖 `rescue-mirror-embedded` 亚马逊运行时。用 `YGO_RELEASE_RUNTIME`、`YGO_RELEASE_MODEL`、`YGO_RELEASE_LIBRARY` 指定本地运行时、模型与原生依赖目录，并用 `YGO_AMAZON_DECK` 指向对应牌表。历史预览版的镜壁和奥古斯塔 Lua 可分别通过 `YGO_AMAZON_MIRROR_SCRIPT` 和 `YGO_AMAZON_AUGUSTA_SCRIPT` 提供。

可以用 [summarize.py](summarize.py) 对按种子和座位配对的两套亚马逊对拍记录和一套直打记录计分。这个入口运行 OCGCore 对拍，SRVPro 点名人机还需要单独接入。
