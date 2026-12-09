---
name: ygo-deck-analyze
description: 游戏王卡组分析与调卡流程。当用户提供 .ydk 并要求分析卡组、判断起手、测试展开或调整卡片张数时使用。完整报告由 deck-parser 和 deck-analyzer 生成。用户给一份新 YDK 要求验证胜率时，自动接入已发布执行器或从输局重放中学习出牌修正，通过固定回归与独立配对验收后跑真实 BO1 并输出先后攻胜率。没有现成卡组执行器也走同一入口。
---

# ygo-deck-analyze

## 职责

这是整个分析流程的协调者（orchestrator）。

负责：
- 建立工作目录和进度追踪文件
- 按顺序执行四个步骤
- 每步完成后将产物 dump 成文件
- 如果某步失败，记录断点，下次可从断点恢复
- 生成最终人类可读报告

不负责：
- 卡片信息获取（由 `ygo-db-cli` 提供）
- 对局分析判断（由 deck-analyzer 处理）

---

## 工作目录结构

每个卡组建立独立目录，命名规则为 `{ydk文件名}_analysis/`。

```
{deck_name}_analysis/
├── TODO.md              # 进度追踪，每步完成后更新
├── deck_raw.csv         # Step 1 产物：CLI 原始返回数据（CSV格式）
├── deck_parsed.json     # Step 2 产物：deck-parser 输出
├── deck_analysis.json   # Step 3 产物：deck-analyzer 输出
└── report.md            # Step 4 产物：最终人类可读报告
```

---

## 断点恢复逻辑

开始前，先检查工作目录是否已存在：

- 如果目录不存在 → 全新开始，执行 Step 1
- 如果目录存在，读取 `TODO.md` → 找到第一个未完成的步骤，从该步骤继续
- 如果某个产物文件存在且非空 → 该步骤视为已完成，跳过

---

## 执行流程

### YDK → 自动验证 → 胜率表

用户提供新 YDK 并询问实测胜率时，直接执行仓库统一入口。默认每个先后攻位置各 100 局，用发布版亚马逊，BO1 不换备。

```sh
node ygo-windbot/experiment/ydk-winrate/run.cjs "/absolute/deck.ydk"
```

1. 校验实际牌表、CDB、Lua 和发布对手。已有完整版且牌表匹配时复用它。光与暗双子原表匹配时，先验收双子完整做场、仪式转接、吃灰与陨石后的续展、对手回合交阻抗和后攻斩杀，再进入随机对局。其他 YDK 用 OCGCore 的合法候选生成策略，比较搜索配置并选定候选。
2. 对没有已验收专项策略的陌生构筑另外抽取诊断种子，收集输局里的关键选择。优先重放开局空过、手坑抢通召、检索或对象选择，以及战阶时机错误。同种子、同手牌和双方前缀校验后，只换一个合法动作并接着打完。记录原动作、替代动作和实际结算差异。利用有收益的分支生成修正。
3. 在独立种子上配对复验修正前后。要确认实际命中，观察净胜负和有效行动变化，并通过牌表适用的固定回归。随机复验未覆盖到修正时，用新种子补测含相应卡片的起手。未命中或有净退步的候选不晋级，失败时自动尝试其他候选。
4. 冻结策略，再用另一批配对种子正式计分。只有标记为 qualified 的报告才给出正式胜率。其他结果保留诊断和未决局，汇报阻塞原因。
5. 直接引用输出目录的 report.md。注明对手版本、策略、先后攻分母和区间。新牌表的自动策略结果按这份策略解释。不要使用已归档的临时人机填补失败。

环境、参数和产物见 [自动对拍运行说明](../../ygo-windbot/experiment/ydk-winrate/README.md)。缺少运行时、卡库或卡片脚本时，记录缺项及阻塞原因。只分析卡组结构或展开时沿用下方流程。


### 可选的起手搜索与张数对拍

用户要求按指定终场评分判断起手，或比较同一牌组的不同张数时，使用 [离线起手搜索](scripts/README.md)。
按用户指定的牌表、评分和对手条件生成样本。搜索可以从牌表和随机种子直接开始。
在调卡报告里记录各手坑档的样本数、加权得分、代表性起手和搜索预算。限时内搜索到的最高分是可达下限。引擎没有产出完整终场的样本单列，等待修正或加预算后再纳入比较。

### Step 1 — 初始化工作目录

1. 根据 `.ydk` 文件名创建工作目录，并创建 `TODO.md`

```bash
mkdir -p {deck_name}_analysis && touch {deck_name}_analysis/TODO.md
```

2. 写 `TODO.md`，内容如下：

```markdown
# {deck_name} 分析进度

## 文件
- ydk: {ydk_filename}
- 开始时间: {timestamp}

## 步骤
- [ ] Step 1: 获取原始卡片数据 → deck_raw.csv
- [ ] Step 2: 解析卡组结构 → deck_parsed.json
- [ ] Step 3: 对局分析 → deck_analysis.json
- [ ] Step 4: 生成报告 → report.md
```

3. 在 `TODO.md` 中将 Step 1 标记为进行中。

---

### Step 2 — 获取原始卡片数据

使用 `ygo-db-cli` 获取卡片信息。如果需要从源码运行 CLI 或选择卡库语言，参见 `ygo-db` skill。

```bash
ygo-db-cli get-cards-by-ydk -i {ydk文件路径} -o deck_raw.csv
```

CLI 工具会将数据（CSV格式）完整 dump 到 `deck_raw.csv`。

> 保存原始数据的目的：如果后续解析逻辑有问题，可以直接重跑解析步骤，不需要重新调用 CLI。

完成后更新 `TODO.md`：
```markdown
- [x] Step 1: 获取原始卡片数据 → deck_raw.csv
```

---

### Step 3 — 解析卡组结构

读取 `deck_raw.csv`，调用 `deck-parser` skill 进行卡组结构解析。

输入：`deck_raw.csv`
输出：按 `deck-parser` skill 定义的 JSON schema 生成结果，dump 到 `deck_parsed.json`。

完成后更新 `TODO.md`：
```markdown
- [x] Step 2: 解析卡组结构 → deck_parsed.json
```

---

### Step 4 — 对局分析

读取 `deck_raw.csv` 和 `deck_parsed.json`，调用 `deck-analyzer` skill 进行完整对局分析。

输入：`deck_raw.csv` + `deck_parsed.json`
输出：按 `deck-analyzer` skill 定义的 JSON schema 生成结果，dump 到 `deck_analysis.json`。

完成后更新 `TODO.md`：
```markdown
- [x] Step 3: 对局分析 → deck_analysis.json
```

---

### Step 4.5 — 一致性校验（Validation）

在生成报告前，执行以下校验。**如果校验失败，不得进入 Step 5，必须先修正。**

**校验逻辑**：

1. 从 `deck_parsed.json` 中提取所有 endboard 卡片名称：
   - `maindeck_endboard` 中的所有卡片
   - `extradeck_monsters` 中 role 为 `endboard` 或 `both` 的所有卡片

2. 从 `deck_analysis.json` 的 `first_turn_board.typical_endboard` 中提取所有已出现的卡片名称（遍历 core / synergy_tech / protection 三个数组）

3. 对比两个列表，找出**在 Parser 中标记为 endboard 但在 Analyzer 的终场描述中完全未出现的卡片**

4. 如果存在缺失卡片：
   - 输出警告：`[VALIDATION FAILED] 以下 endboard 卡片未在终场分析中出现：{卡名列表}`
   - **重新触发 deck-analyzer 的 Step 2**，要求对缺失卡片补充分析并更新 `deck_analysis.json`
   - 校验通过后才进入 Step 5

5. 如果无缺失：
   - 输出：`[VALIDATION PASSED] 所有 endboard 卡片均已在终场分析中覆盖`
   - 直接进入 Step 5

完成后更新 `TODO.md`：
```markdown
- [x] Step 4.5: 一致性校验 → PASSED / FAILED+修正
```

---

### Step 5 — 生成人类可读报告

读取 `deck_parsed.json` 和 `deck_analysis.json`，生成自然语言分析报告，dump 到 `report.md`。

报告格式见下方「报告模板」。

完成后更新 `TODO.md`：
```markdown
- [x] Step 4: 生成报告 → report.md

## 完成
- 完成时间: {timestamp}
```

---

## 报告模板

`report.md` 必须使用以下结构：

```markdown
# {archetype} 卡组分析报告

**卡组类型**：{deck_type} ｜ **操作难度**：{difficulty}  
**主卡组**：{main}张 ｜ **额外卡组**：{extra}张 ｜ **副卡组**：{side}张

---

## 卡组概览

{用2-3句话描述卡组的核心机制和风格}

**主引擎**：{primary_engine}  
**副引擎 / Package**：{secondary_engines}

---

## 起手稳定性

- Starter（{starter_total_copies}张）开出率：刚好1张 {starter_exactly_1} ／ 刚好2张 {starter_exactly_2} ／ 至少1张 {starter_at_least_1} ／ 至少2张 {starter_at_least_2}
- 手坑（{handtrap_total_copies}张）开出率：刚好1张 {handtrap_exactly_1} ／ 刚好2张 {handtrap_exactly_2} ／ 至少1张 {handtrap_at_least_1} ／ 至少2张 {handtrap_at_least_2}

{用1-2句话说明稳定性的含义，例如"平均每4手有3手能正常启动"}

---

## 典型先攻终场

**终场类型**：{board_type}  
**妨碍数量**：{interaction_count}

| 终场卡片 | 作用 |
|---|---|

**抗性**：{抗性说明}  
**自锁风险**：{self_lock_risk}

> 如果终场类型为 `RESOURCE_DENIAL_BOARD`，在此说明对手的哪些资源会被破坏，以及通常在第几回合让对手断粮。

---

## 展开多样性

**整体评价**：{overall_verdict} — {overall_reason}

| 干扰类型 | 应对能力 | 说明 |
|---|---|---|
{干扰类型列表}

---

## 终场弱点

**最大威胁**：{biggest_threat} — {biggest_threat_reason}

**盘面突破手段**

| 去除手段 | 有效程度 | 原因 |
|---|---|---|
{盘面突破列表}

**机制封锁手段**

| 封锁类型 | 有效程度 | 原因 |
|---|---|---|
{机制封锁列表}

---

## 系统性弱点

{对每个系统性弱点用一段话说明：依赖什么机制、哪些卡能针对、被针对后还能做什么、这类卡在当前 meta 中是否常见}

---

## 手坑敏感度

| 手坑 | 影响程度 | 被打断时机 |
|---|---|---|
{手坑列表}

---

## 关键 Chokepoint

{对每个 chokepoint 用一段话说明：是什么、为什么关键、怕什么、有没有替代路}

---

## 后攻能力

{用自然语言描述后攻突破手段、效率、突破后余力、OTK 潜力}

---

## 资源续航

{用自然语言描述检索机制、墓地循环、面对增殖G的策略、长局能力}

---

## 六维评分

| 维度 | 分数 | 说明 |
|---|---|---|
| 起手稳定性 consistency | {value}/10 | {reason} |
| 终场上限 ceiling | {value}/10 | {reason} |
| 抗干扰能力 resilience | {value}/10 | {reason} |
| 后攻能力 going_second | {value}/10 | {reason} |
| 资源续航 grind | {value}/10 | {reason} |
| 展开多样性 route_diversity | {value}/10 | {reason} |

---

## 总结

**优势**
{优势列表}

**弱点**
{弱点列表，包含具体卡名和场景}
```

---

## 错误处理

如果某个步骤失败：
1. 停止执行，告知用户哪步失败、失败原因、以及已保存的产物文件路径
2. 用户下次重新触发时，从失败步骤重新开始
