// 武器数值：客户端（手感/显示）和服务器（伤害判定）共用这一份。
// 服务器 game-server/src/index.js 会直接 import 这个文件，改了要重新部署服务器。
//
// fireMs  两发之间最短间隔（毫秒）      auto    按住连发
// mag     弹匣                          reload  换弹时间（毫秒）
// body / head  每发（每颗弹丸）伤害     pellets 一枪几颗弹丸（霰弹枪）
// falloff [开始衰减距离, 衰减到最低的距离, 最低倍率]
// range   最远有效距离（米）
// base    静止时散布（弧度）           move    满速移动时额外散布
// recoil  每发抬枪量（弧度）           speed   拿着它的移动速度倍率
// adsFov  开镜视角                     adsSpread 开镜后散布倍率

export const WEAPON_STATS = {
  rifle: {
    name: '突击步枪', slot: 'primary', auto: true, fireMs: 110, mag: 30, reload: 2200,
    body: 26, head: 80, range: 200, base: 0.002, move: 0.075, recoil: 0.011, speed: 1,
    adsFov: 38, adsSpread: 0.45,
  },
  smg: {
    name: '冲锋枪', slot: 'primary', auto: true, fireMs: 72, mag: 25, reload: 1800,
    body: 18, head: 45, falloff: [15, 35, 0.6], range: 120, base: 0.008, move: 0.03, recoil: 0.007, speed: 1.05,
    adsFov: 55, adsSpread: 0.7,
  },
  shotgun: {
    name: '霰弹枪', slot: 'primary', auto: false, fireMs: 850, mag: 6, reload: 2600, pellets: 9,
    body: 14, head: 28, falloff: [7, 22, 0.25], range: 40, base: 0.065, move: 0.02, recoil: 0.05, speed: 1,
    adsFov: 60, adsSpread: 0.85,
  },
  sniper: {
    name: '狙击枪', slot: 'primary', auto: false, fireMs: 1500, mag: 5, reload: 3000,
    body: 110, head: 200, range: 250, base: 0.07, move: 0.12, recoil: 0.06, speed: 0.88,
    adsFov: 18, adsSpread: 0.02, scope: true,
  },
  lmg: {
    name: '轻机枪', slot: 'primary', auto: true, fireMs: 92, mag: 60, reload: 3600,
    body: 24, head: 60, range: 200, base: 0.004, move: 0.1, recoil: 0.009, speed: 0.88,
    adsFov: 45, adsSpread: 0.5,
  },
  pistol: {
    name: '手枪', slot: 'secondary', auto: false, fireMs: 150, mag: 12, reload: 1500,
    body: 26, head: 70, falloff: [20, 45, 0.7], range: 120, base: 0.004, move: 0.035, recoil: 0.014, speed: 1.05,
    adsFov: 55, adsSpread: 0.6,
  },
  revolver: {
    name: '左轮', slot: 'secondary', auto: false, fireMs: 420, mag: 6, reload: 2300,
    body: 50, head: 140, range: 150, base: 0.003, move: 0.06, recoil: 0.04, speed: 1.05,
    adsFov: 50, adsSpread: 0.5,
  },
  // 近战：左键轻击，右键重击（knife2）。四种刀只是外观和检视动作不同，数值一样
  knife: {
    name: '刀', slot: 'melee', auto: true, fireMs: 420, body: 50, head: 50, range: 2.4, speed: 1.12,
  },
  knife2: {
    name: '刀（重击）', slot: 'melee', auto: false, fireMs: 1000, body: 75, head: 75, range: 2.1, speed: 1.12,
  },
};

export const PRIMARIES = ['rifle', 'smg', 'shotgun', 'sniper', 'lmg'];
export const SECONDARIES = ['pistol', 'revolver'];

export const KNIVES = {
  forward: '正手刀',
  reverse: '反手刀',
  butterfly: '蝴蝶刀',
  karambit: '爪刀',
  kabar: 'KA-BAR（网上模型）',
  butterfly2: '蝴蝶刀（网上模型）',
};

// 伤害随距离衰减
export function damageAt(stats, head, dist) {
  let dmg = head ? stats.head : stats.body;
  const f = stats.falloff;
  if (f && dist > f[0]) {
    const k = Math.min(1, (dist - f[0]) / (f[1] - f[0]));
    dmg *= 1 - k * (1 - f[2]);
  }
  return Math.round(dmg);
}
