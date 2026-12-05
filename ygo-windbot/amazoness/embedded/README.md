# 7911 亚马逊先攻展开

2026-12-04 的 7911 归档把标准展开的选择放在 `WindBot.exe` 的 `RankedAmazoness` 中。它识别单启动及少数固定特例。多张启动牌同手时，部分起手退回普通排序，例如三张叫声时检索救出剧，空场进入对手回合。

[迭代结果与候选包](../../../artifacts/amazoness/2026-12-05/opening/README.md)

[AmazonessOpening.cs](AmazonessOpening.cs) 给重复叫声、重复战士长、增援搭配格斗战士或魅惑之舞，以及诅咒师、格斗战士、叫声同手匹配已有路线。判断使用先攻第一回合首次读取的己方起手。己方效果被无效，或已登记的对手抽牌手坑结算后，清除本轮新增的路线偏好，由原执行器按可选动作继续决策。

## 构建

解压[亚马逊归档](../../../artifacts/7911-bot-deployment-20261204/amazoness-7911-20261204.zip)，准备独立的候选副本。使用面向 .NET Framework 4.8 的 Roslyn C# 编译器，以及适用该框架的 Mono.Cecil 0.11.1。以下命令中的 `$BASE` 和 `$RUNTIME` 指向原始与候选副本的 `runtime` 目录，`$CECIL` 指向 `Mono.Cecil.dll`。从本目录执行。

```sh
csc -nologo -deterministic -target:library -reference:"$BASE/WindBot.exe" \
  -out:"$RUNTIME/AmazonessOpening.dll" AmazonessOpening.cs
csc -nologo -deterministic -reference:"$CECIL" -out:PatchAmazonessOpening.exe PatchAmazonessOpening.cs
MONO_PATH="$(dirname "$CECIL")" mono PatchAmazonessOpening.exe \
  "$BASE/WindBot.exe" "$RUNTIME/AmazonessOpening.dll" "$RUNTIME/WindBot.exe"
```

生成器校验原始 `WindBot.exe` 的 SHA-256。用归档内的 `amazon-hook.cjs` 和配置样例，把隔离服的 `embeddedRuntime` 指向候选副本。回滚时重新指向原始副本并重启该隔离服。

## 复测

使用 [7911 共用资源](../../../artifacts/7911-bot-deployment-20261204/ygopro-7911-20261204.zip)、SRVPro2 1.0.0 和 `koishipro-core.js` 1.5.5。从仓库根目录运行。例中 `32509` 为测试侧车的 HTTP 端口，`32928` 为侧车连接的回放房间端口。

```sh
NODE_PATH="$FIXTURE/node_modules" node ygo-windbot/tests/amazoness-openings.cjs \
  http://127.0.0.1:32509/ 32928 "$FIXTURE" "$RUNTIME" \
  ygo-windbot/tests/fixtures/amazoness-openings.json "$YGOPRO"
```

测试用正式 40/15 牌表和固定牌序，从实际响应打到对手回合。线下评分记录剑圣、鲜花、带祭杖装备的乔治、具备发动资源的救出剧与罗刹，以及刻不知实际抽二。普通手坑与其他终场卡随实测记录列出。整局对拍使用 `senet-matchups.cjs --deck Amazoness --bot-amazoness-service`，原版和候选版用同种子各打先后攻。
