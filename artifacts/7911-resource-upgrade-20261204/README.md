# 7911 卡库与人机升级

北京时间 2026-12-04 19:07，7911 加载新的基础卡库和 MyCard 超先行 30.2。服务日志记录 4 个数据库、15,318 张卡。公网握手回报 0x1362。

## YGOPro 资源

- 基础卡库采用 [MyCard 简体中文卡库 91d9215](https://github.com/mycard/ygopro-database/tree/91d921597cbef26a8acccc6e07921989b3829b6d/locales/zh-CN)，卡片脚本采用 [KoishiPro 脚本 f550dd1](https://code.moenext.com/nanahira/ygopro-scripts/commit/f550dd11cb204ff833d577e6861dc8f3f1031960)。基础卡库 SHA-256 为 `549e2ba224b0e30cb177181d1f4da9aa84c874d21096352402a1e84d2ffdce19`。
- [超先行 30.2](https://cdn02.moecube.com/ygopro-super-pre/archive/ygopro-super-pre-30.2.ypk) 的 SHA-256 为 `649c69b6c31c786f645ae67f7e460c8faadc02c519d583155885798e852db30d`。
- SRVPro2 运行版本为 1.0.0，OCGCore 仍使用既有的 `koishipro-core.js` 1.5.5。隔离引擎检查了 15 个正式卡号、两套人机牌表和 5 张新卡的 Lua。

## 人机构筑

- 亚马逊 9 个、海海海 6 个旧卡号换成正式卡号。[卡号对应表](candidate-decks/card-id-migration.json)
- 亚马逊迁移了执行器和权重中的卡号。正式卡号使救出剧的可选卡列表重新排序，迁移时把现网已验证的检索和特召选择映射到新版合法选项。隔离验收通过 8 手固定先攻和 1 局后攻。[亚马逊回归](amazon-isolate-verified.json)
- 海海海用正式卡号执行动作，匹配现有模型时保留训练数据使用的卡片身份，先走经过实盘验证的无干扰标准路线。隔离验收通过 8 手固定起手和 4 手随机实盘。[海海海回归](sea-metrics.json)
- 两套牌的卡片比例沿用原构筑。海海海的 32 手同种子试验中，第三张礁湖只提升了 1 分，现网版保留第二张灵王的波动。[配对试验](sea-build-comparison.json)

## 生产验收

服务器切换后，双子、亚马逊和海海海均完成了点名测试对局。原启动器、配置和卡库保存在服务器 `C:\srvpro2-trial\resource-update-20261204\before-cutover`。[切换记录](production-cutover.json)
