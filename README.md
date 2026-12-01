# 方块死斗

部署在 <https://jiahanyi1218.me> 的网页多人 FPS，可以和朋友一起玩。

- 打开网页 → 填昵称 → 把房间码（或页面上的分享链接，如 `https://jiahanyi1218.me/#ABCD`）发给朋友 → 大家进同一个房间
- 按 B 打开背包选主武器（步枪/冲锋枪/霰弹枪/狙击枪/机枪）、副武器（手枪/左轮）和刀（正手/反手/蝴蝶/爪刀）
- 每个房间最多 8 人，死斗模式，先拿到 20 杀的人获胜，8 秒后自动开下一局
- 需要电脑（键盘 + 鼠标）和支持 WebGL 的浏览器（Chrome / Edge / Firefox）

## 结构

| 路径 | 作用 |
| --- | --- |
| `index.html`, `css/game.css` | 菜单和 HUD |
| `js/game.js` | 渲染（three.js）、移动和碰撞、射击、联网 |
| `js/map.js` | 地图（轴对齐方块）、出生点、射线检测 |
| `js/weapon-stats.js` | 武器数值（伤害、射速、弹匣……），**服务器也 import 这个文件**，改完要重新部署服务器 |
| `js/viewmodels.js` | 第一人称枪/刀/手臂模型，检视、挥刀、切枪、换弹动画 |
| `js/character.js` | 其他玩家的人物模型（IK 摆手脚），走路/蹲/跳/开枪/换弹/挥刀/切枪/倒地动作 |
| `assets/models/` | 网上下载的两把刀模型（见下方署名） |
| `js/vendor/GLTFLoader.js` | three.js 的 glTF 加载器（r160，加载上面的模型） |
| `js/audio.js` | WebAudio 合成音效 |
| `js/vendor/three.module.min.js` | three.js r160 |
| `game-server/` | 联机服务器：Cloudflare Worker + Durable Objects，每个房间码一个实例 |

移动和命中判定在客户端算，服务器只做射速、存活、距离等基本校验（给朋友玩够用，防不了作弊）。
改地图时，`js/map.js` 和 `game-server/src/index.js` 里的 `SPAWNS` 要一起改。

## 本地开发

```bash
python3 -m http.server 5510                       # 静态页面
cd game-server && npx wrangler dev --port 8787    # 联机服务器
```

页面在 `localhost` 打开时会自动连 `ws://localhost:8787`，否则连 `wss://fps.jhy20061218.workers.dev`。

## 部署

- 页面：推送到 `main`，GitHub Pages 自动发布
  - 改了 JS/CSS 后，把 `index.html` 和 `js/game.js` 里的 `?v=数字` 一起加 1，避免浏览器用旧缓存
- 服务器：`cd game-server && npx wrangler deploy`

## 旧网站

原来的个人主页、日记、留言箱备份在分支 `backup/site-2026-12-01` 和标签 `backup-site-2026-12-01`：

```bash
git checkout backup-site-2026-12-01
```

## 模型署名

- [Butterfly Knife](https://poly.pizza/m/FnD4lI5Wz1) by Ginsta，CC-BY 3.0，来自 Poly Pizza（换了材质，加了把手翻转动画）
- [KA-BAR](https://poly.pizza/m/bAaO335d6A) by Pichuliru，CC0，来自 Poly Pizza（换了材质）
