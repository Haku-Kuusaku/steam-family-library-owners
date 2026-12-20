import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/ui/core.js', import.meta.url), 'utf8');

test('详情页优先核对 Steam 当前路由，主页和收藏夹忽略残留游戏信息', () => {
  const route = runInNewContext(`${source}\nfamilyLensDetailRoute`);
  assert.equal(route('/library/app/1364780', ''), 1364780);
  assert.equal(route('/library/app/42?tab=about', '#/library/app/10'), 42);
  assert.equal(route('/library/home', '#/library/app/42'), 0);
  assert.equal(route('/library/collection/5', ''), 0);
  assert.equal(route(undefined, '#/library/app/42'), 42);
  assert.equal(route(undefined, ''), null);
});

test('封面容器可独立于竖图和文件名识别，切换时排除旧图与主页', () => {
  const find = runInNewContext(`${source}\nfamilyLensDetailContainer`);
  const win = { getComputedStyle: () => ({ visibility: 'visible' }) };
  let image = null;
  const hero = {
    querySelector: selector => selector.includes('fileuploadlogo') ? {} : image,
    getBoundingClientRect: () => ({ width: 960, height: 320 }),
  };
  const doc = { querySelectorAll: () => [{ parentElement: hero }] };
  assert.equal(find(doc, win, 42, 16).hero, hero);
  assert.equal(find(doc, win, 42, 16).appid, 42);
  assert.equal(find(doc, win, 0, 16), null);
  assert.equal(find(doc, win, null, 16).appid, 16);
  image = { src: '/assets/99/library_hero.jpg' };
  assert.equal(find(doc, win, 42, 16), null);
  assert.equal(find(doc, win, null, 16).appid, 99);
  hero.getBoundingClientRect = () => ({ width: 0, height: 0 });
  assert.equal(find(doc, win, 99, 16), null);
});

test('持有者界面不重复显示 Steam 原生首选标记', () => {
  assert.doesNotMatch(source, /首选|fl-pref/);
});

test('详情面板位置显示三种指定的状态描述', () => {
  assert.match(source, /\['follow', '随封面滚动'\], \['sticky', '常驻于详情页'\]/);
  assert.match(source, /\['hidden', '不显示详情面板'\]/);
  assert.doesNotMatch(source, /右上角 · 滚动吸附/);
});

const { familyLensAllowedIds, familyLensMergeHomeIds, familyLensKeepCards,
  familyLensNormalizePreferences, familyLensPanelGeometry, familyLensTooltipGeometry,
  familyLensShouldShowBadgeCount, familyLensBadgeAvatarLimit,
  familyLensIsNonSteamId, familyLensKeepNonSteam, familyLensAllowsAppId,
  familyLensNextSelection, familyLensNextMode, familyLensFindHeaderHost,
  familyLensAvatarSources, familyLensMemberVisualKey } = runInNewContext(
  `${source}\n({ familyLensAllowedIds, familyLensMergeHomeIds, familyLensKeepCards, familyLensNormalizePreferences, familyLensPanelGeometry, familyLensTooltipGeometry, familyLensShouldShowBadgeCount, familyLensBadgeAvatarLimit, familyLensIsNonSteamId, familyLensKeepNonSteam, familyLensAllowsAppId, familyLensNextSelection, familyLensNextMode, familyLensFindHeaderHost, familyLensAvatarSources, familyLensMemberVisualKey })`,
);

test('Demo 优先于免费，免费游玩标签优先于非共享，保留原许可状态', () => {
  const label = runInNewContext(source + '\nfamilyLensBadgeLabel');
  for (const isFree of [true, false, null]) {
    const info = { excludedFromSharing: true, isFree, freeToPlayTag: true };
    assert.equal(label(info, []), '免费');
    assert.equal(info.isFree, isFree);
    assert.equal(label({ ...info, isDemo: true }, []), 'Demo');
    assert.equal(label({ isDemo: true, isFree, excludedFromSharing: true }, []), 'Demo');
  }
});

test('免费标记优先，非共享独立判断，未知价格不推断为免费', () => {
  const label = runInNewContext(source + '\nfamilyLensBadgeLabel');
  for (const isFree of [false, null]) {
    assert.equal(label({ isFree, excludedFromSharing: true, copies: 2 }, null), '非共享');
  }
  for (const excludedFromSharing of [true, false, null]) {
    assert.equal(label({ isFree: true, excludedFromSharing, copies: 2 }, []), '免费');
  }
  assert.equal(label({ owner: 0, copies: 1 }, []), '1 份');
  assert.equal(label({ excludedFromSharing: false, copies: 2 }, [1, 2]), '2 份');
  assert.equal(label({ copies: 2 }, undefined), '查询中');
  assert.equal(label({ copies: 2 }, null), '查询失败');
});

test('列表与卡片的副本数字开关独立，非共享和查询状态仍显示', () => {
  const defaults = familyLensNormalizePreferences(null);
  assert.equal(familyLensShouldShowBadgeCount(true, false, false, defaults), true);
  assert.equal(familyLensShouldShowBadgeCount(false, false, false, defaults), true);
  const hiddenCard = familyLensNormalizePreferences({ cardShowCopyCount: false });
  assert.equal(familyLensShouldShowBadgeCount(true, false, false, hiddenCard), true);
  assert.equal(familyLensShouldShowBadgeCount(false, false, false, hiddenCard), false);
  assert.equal(familyLensShouldShowBadgeCount(false, true, false, hiddenCard), true);
  assert.equal(familyLensShouldShowBadgeCount(false, false, true, hiddenCard), true);
  const hiddenList = familyLensNormalizePreferences({ listShowCopyCount: false });
  assert.equal(familyLensShouldShowBadgeCount(true, false, false, hiddenList), false);
  assert.equal(familyLensShouldShowBadgeCount(false, false, false, hiddenList), true);
});

test('游戏卡片与左侧列表分别限制展示头像，份数数字不受影响', () => {
  const preferences = familyLensNormalizePreferences({ listAvatarLimit: 2, cardAvatarLimit: 4 });
  assert.equal(familyLensBadgeAvatarLimit(true, preferences), 2);
  assert.equal(familyLensBadgeAvatarLimit(false, preferences), 4);
  assert.equal(familyLensNormalizePreferences({ cardAvatarLimit: 99 }).cardAvatarLimit, 5);
  assert.equal(familyLensNormalizePreferences({ cardAvatarLimit: -1 }).cardAvatarLimit, 1);
  assert.equal(familyLensShouldShowBadgeCount(false, false, false, preferences), true);
});

test('成员头像提示框跟随按钮且不越过窗口右侧', () => {
  const viewport = { width: 680, height: 450 };
  assert.deepEqual({ ...familyLensTooltipGeometry(
    { left: 630, width: 36, top: 42, bottom: 80 },
    { width: 220, height: 54 }, viewport,
  ) }, { left: 452, top: 88 });
  assert.deepEqual({ ...familyLensTooltipGeometry(
    { left: 10, width: 36, top: 400, bottom: 438 },
    { width: 220, height: 54 }, viewport,
  ) }, { left: 8, top: 338 });
});

test('成员筛选：并集、交集和清除', () => {
  const apps = new Map([[1, {}], [2, {}], [3, {}]]);
  const owners = new Map([[1, [10]], [2, [20]], [3, [10, 20]]]);
  const ownedByIds = (id) => owners.get(id);
  assert.deepEqual([...familyLensAllowedIds(apps, [10, 20], 'union', ownedByIds)], [1, 2, 3]);
  assert.deepEqual([...familyLensAllowedIds(apps, [10, 20], 'intersection', ownedByIds)], [3]);
  assert.deepEqual([...familyLensAllowedIds(apps, [], 'union', ownedByIds)], [1, 2, 3]);
});

test('未选成员显示全部；选择成员默认并集，交集可切换，全部会清空选择', () => {
  const first = familyLensNextSelection([], 'union', 10);
  assert.deepEqual({ members: [...first.members], mode: first.mode }, { members: [10], mode: 'union' });
  const second = familyLensNextSelection(first.members, 'union', 20);
  assert.deepEqual({ members: [...second.members], mode: second.mode },
    { members: [10, 20], mode: 'union' });
  const intersection = familyLensNextMode(second.members, second.mode, 'intersection');
  assert.deepEqual({ members: [...intersection.members], mode: intersection.mode },
    { members: [10, 20], mode: 'intersection' });
  const withThird = familyLensNextSelection(intersection.members, intersection.mode, 30);
  assert.deepEqual({ members: [...withThird.members], mode: withThird.mode },
    { members: [10, 20, 30], mode: 'intersection' });
  const unionAgain = familyLensNextMode(withThird.members, withThird.mode, 'intersection');
  assert.deepEqual({ members: [...unionAgain.members], mode: unionAgain.mode },
    { members: [10, 20, 30], mode: 'union' });
  const all = familyLensNextMode(intersection.members, intersection.mode, 'all');
  assert.deepEqual({ members: [...all.members], mode: all.mode }, { members: [], mode: 'union' });
  assert.equal(familyLensNextMode([], 'union', 'intersection').mode, 'union');
  const removed = familyLensNextSelection([10], 'intersection', 10);
  assert.deepEqual({ members: [...removed.members], mode: removed.mode },
    { members: [], mode: 'union' });
  const cleared = familyLensNextSelection([10, 20], 'intersection', null);
  assert.deepEqual({ members: [...cleared.members], mode: cleared.mode },
    { members: [], mode: 'union' });
});

test('非 Steam 快捷方式只随本人或含本人的并集保留', () => {
  const shortcut = 0x80000001;
  const allowed = new Set([100]);
  assert.equal(familyLensIsNonSteamId(shortcut), true);
  assert.equal(familyLensIsNonSteamId(shortcut - 0x100000000), true);
  assert.equal(familyLensIsNonSteamId(100), false);
  assert.equal(familyLensKeepNonSteam([10], 'intersection', 10), true);
  assert.equal(familyLensKeepNonSteam([10, 20], 'union', 10), true);
  assert.equal(familyLensKeepNonSteam([10, 20], 'intersection', 10), false);
  assert.equal(familyLensKeepNonSteam([20], 'union', 10), false);
  assert.equal(familyLensAllowsAppId(shortcut, allowed, [10, 20], 'union', 10), true);
  assert.equal(familyLensAllowsAppId(shortcut, allowed, [10, 20], 'intersection', 10), false);
  assert.equal(familyLensAllowsAppId(999, allowed, [10], 'union', 10), false);
});

test('主页集合更新时保留原本被筛掉的有效游戏，并纳入新游戏', () => {
  const valid = new Map([[1, {}], [2, {}], [3, {}], [4, {}]]);
  const restored = familyLensMergeHomeIds([1, 2, 3, 9], [2, 4], valid);
  assert.deepEqual([...restored], [1, 2, 3, 4]);
  assert.deepEqual([...familyLensMergeHomeIds([1, 0x80000001], [2], valid)],
    [1, 0x80000001, 2]);
});

test('顶栏 DOM 变化时选择导航行或顶栏外壳，而非直接退回 body', () => {
  const makeElement = (width, height, top, right = width) => ({
    getBoundingClientRect: () => ({ width, height, top, right, bottom: top + height }),
  });
  const nav = makeElement(1000, 42, 40);
  const shell = makeElement(1000, 95, 0);
  const doc = (matches) => ({ querySelectorAll: (selector) => matches[selector] || [] });
  assert.equal(familyLensFindHeaderHost(doc({
    '.TopBar .SuperNavBar': [nav], '.TopBar': [shell],
  })).element, nav);
  assert.deepEqual({ ...familyLensFindHeaderHost(doc({ '.TopBar': [shell] })) },
    { element: shell, kind: 'topbar', selector: '.TopBar' });
  const partialNav = makeElement(450, 42, 40, 450);
  const wideDoc = doc({ '.TopBar .SuperNavBar': [partialNav], '.TopBar': [makeElement(1200, 95, 0)] });
  wideDoc.defaultView = { innerWidth: 1200 };
  assert.equal(familyLensFindHeaderHost(wideDoc).kind, 'topbar');
  assert.equal(familyLensFindHeaderHost(doc({ '.TopBar': [makeElement(1000, 0, 0)] })), null);
  const renamedShell = makeElement(1200, 95, 0);
  const renamedNav = makeElement(450, 42, 40, 450);
  renamedNav.parentElement = renamedShell;
  const renamedDoc = doc({ '[class*="SuperNavBar"]': [renamedNav] });
  renamedDoc.defaultView = { innerWidth: 1200 };
  assert.equal(familyLensFindHeaderHost(renamedDoc).element, renamedShell);
  const link = { ...makeElement(55, 42, 40, 200), textContent: '库', parentElement: renamedNav };
  const semanticDoc = doc({ 'a,button,[role="link"],[role="button"]': [link] });
  semanticDoc.defaultView = { innerWidth: 1200 };
  assert.equal(familyLensFindHeaderHost(semanticDoc).element, renamedShell);
  const menuRow = { ...makeElement(1189, 32, 34, 1200),
    children: ['', '', '商店', '库', '社区', '玩家名'].map(textContent => ({ textContent })) };
  const hashedDoc = { ...doc({}), defaultView: { innerWidth: 1200 }, elementsFromPoint: () => [menuRow] };
  assert.equal(familyLensFindHeaderHost(hashedDoc).element, menuRow);
  menuRow.children = [{ textContent: '库' }, { textContent: '主页' }];
  assert.equal(familyLensFindHeaderHost(hashedDoc), null);
  assert.equal(familyLensFindHeaderHost(doc({ 'header': [makeElement(1200, 95, 200)] })), null);
});

test('头像哈希、Steam 图片地址和本地缓存依次回退；成员资料变化会改变重绘签名', () => {
  const id = 12345;
  const hash = 'a'.repeat(40);
  const local = `https://steamloopback.host/avatarcache/${76561197960265728n + BigInt(id)}.png`;
  assert.deepEqual([...familyLensAvatarSources(hash, id)],
    [`https://avatars.steamstatic.com/${hash}_medium.jpg`, local]);
  assert.deepEqual([...familyLensAvatarSources('https://avatars.akamai.steamstatic.com/a.jpg', id)],
    ['https://avatars.akamai.steamstatic.com/a.jpg', local]);
  assert.deepEqual([...familyLensAvatarSources('https://example.com/a.jpg', id)], [local]);
  assert.notEqual(familyLensMemberVisualKey({ accountId: id, avatar: '' }),
    familyLensMemberVisualKey({ accountId: id, avatar: hash }));
  assert.match(source, /list\.map\(familyLensMemberVisualKey\)/);
  assert.match(source, /members\.map\(familyLensMemberVisualKey\)/);
});

test('云过期等独特样式的库列表行无需三个样本，列表外同样式不继承识别', () => {
  const row = { key: 'cloud-error', isLibraryRow: true, img: { src: '/assets/774171/icon.jpg' },
    rect: { left: 0, width: 420, height: 26 } };
  const keys = new Set();
  assert.equal(familyLensKeepCards([row], keys, 420, 774171).length, 1);
  assert.equal(familyLensKeepCards([{ ...row, isLibraryRow: false }], keys, 420, null).length, 0);
});

test('一两张收藏夹游戏卡可识别，但详情配图和左侧小图标不误判', () => {
  const portrait = {
    key: 'portrait',
    img: { src: 'https://steamcdn/assets/123/library_600x900.jpg' },
    rect: { left: 540, width: 190, height: 285 },
  };
  const leftIcon = {
    key: 'icon',
    img: { src: 'https://steamcdn/assets/456/library_600x900.jpg' },
    rect: { left: 20, width: 300, height: 24 },
  };
  assert.deepEqual(familyLensKeepCards([portrait, leftIcon], new Set(), 420, null).map((c) => c.key), ['portrait']);
  assert.deepEqual(familyLensKeepCards([portrait], new Set(), 420, 123).map((c) => c.key), []);
});

test('详情面板随封面滚动时仅被主顶栏裁切，0 对齐封面右上角', () => {
  const viewport = { width: 2048, height: 1104, headerBottom: 94, occlusionBottom: 154 };
  const p = { placement: 'follow', verticalInset: 0, horizontalInset: 0 };
  const before = familyLensPanelGeometry({ top: 100, bottom: 500, right: 1800 }, viewport, 280, p);
  const after = familyLensPanelGeometry({ top: -100, bottom: 300, right: 1800 }, viewport, 280, p);
  assert.deepEqual({ ...before }, { top: 100, right: 248, clipTop: 0, hidden: false });
  assert.deepEqual({ ...after }, { top: -100, right: 248, clipTop: 194, hidden: false });
  assert.deepEqual({ ...familyLensPanelGeometry({ top: 100, bottom: 500, right: 1800 }, viewport, 280,
    { placement: 'follow', verticalInset: 50, horizontalInset: 0 }) },
  { top: 150, right: 248, clipTop: 0, hidden: false });
  assert.equal(familyLensPanelGeometry({ top: -350, bottom: 50, right: 1800 }, viewport, 280, p).hidden, true);
});

test('合并吸附/固定模式并对齐两种显示策略的右上角', () => {
  const viewport = { width: 2048, height: 1104, headerBottom: 94, occlusionBottom: 154 };
  const visible = { top: 180, bottom: 580, right: 1800 };
  const scrolled = { top: -100, bottom: 300, right: 1800 };
  const initiallyVisibleViewport = { ...viewport, occlusionBottom: 94 };
  assert.deepEqual({ ...familyLensPanelGeometry(visible, initiallyVisibleViewport, 280,
    { placement: 'sticky', verticalInset: 0, horizontalInset: 0 }) },
  { top: 180, right: 248, clipTop: 0, hidden: false });
  assert.deepEqual({ ...familyLensPanelGeometry(visible, initiallyVisibleViewport, 280,
    { placement: 'follow', verticalInset: 0, horizontalInset: 0 }) },
  { top: 180, right: 248, clipTop: 0, hidden: false });
  assert.deepEqual({ ...familyLensPanelGeometry(scrolled, viewport, 280,
    { placement: 'sticky', verticalInset: 0, horizontalInset: 0 }) },
  { top: 164, right: 248, clipTop: 0, hidden: false });
  assert.equal(familyLensPanelGeometry(scrolled, viewport, 280,
    { placement: 'sticky', verticalInset: 30 }).top, 164);
  assert.equal(familyLensPanelGeometry(scrolled, viewport, 280,
    { placement: 'sticky', horizontalInset: 30 }).right, 278);
  assert.equal(familyLensPanelGeometry(scrolled, viewport, 280,
    { placement: 'fixed' }).top, 164);
  assert.equal(familyLensPanelGeometry({ top: -350, bottom: 50, right: 1800 }, viewport, 280,
    { placement: 'sticky', verticalInset: 0, horizontalInset: 0 }).hidden, false);
  assert.equal(familyLensPanelGeometry(scrolled, viewport, 280, { placement: 'hidden' }).hidden, true);
});

test('吸附只跟随滚动区外的固定操作栏，不追随经过顶部的好友或笔记栏目', () => {
  const bottom = runInNewContext(source + '\nfamilyLensActionBarBottom');
  const win = { getComputedStyle: n => n.style };
  const hero = { right: 2036, width: 1400, top: -500, bottom: -180 };
  const box = height => ({ style: { position: 'absolute', opacity: '1', zIndex: '2' },
    getBoundingClientRect: () => ({ top: 79, bottom: 79 + height, height, width: 1400, right: 2036 }) });
  const bar = box(94);
  const viewport = { parentElement: { previousElementSibling: bar } };
  for (const height of [130, 170, 90]) {
    viewport.firstElementChild = box(height);
    const occlusionBottom = bottom(viewport, hero, 79, win);
    assert.equal(occlusionBottom, 173);
    assert.equal(familyLensPanelGeometry(hero, { width: 2048, height: 1104, headerBottom: 79,
      occlusionBottom }, 140, { stickyGap: 12 }).top, 185);
  }
  bar.style.opacity = '0';
  assert.equal(bottom(viewport, hero, 79, win), 79);
  viewport.parentElement.previousElementSibling = null;
  assert.equal(bottom(viewport, hero, 79, win), 79);
});

test('常驻面板随封面消耗垂直偏移，先贴顶栏再贴操作栏，回滚后复位', () => {
  const p = { placement: 'sticky', verticalInset: 55, horizontalInset: 10 };
  for (const [scroll, bar, expected] of [[0,79,134],[35,79,99],[55,79,89],[180,79,89],
    [320,175,185],[490,130,140],[170,79,89],[0,79,134]]) {
    const pos = familyLensPanelGeometry({ top: 79-scroll, bottom: 399-scroll, right: 2036 },
      { width: 2048, height: 1104, headerBottom: 79, occlusionBottom: bar }, 184, p);
    assert.deepEqual({ ...pos }, { top: expected, right: 22, clipTop: 0, hidden: false });
  }
});

test('吸附间距独立调节，初始垂直偏移为零时也能贴齐封面', () => {
  const top = (scroll, stickyGap, placement = 'sticky') => familyLensPanelGeometry(
    { top: 79-scroll, bottom: 399-scroll, right: 2036 },
    { width: 2048, height: 1104, headerBottom: 79, occlusionBottom: scroll >= 320 ? 175 : 79 },
    184, { placement, stickyGap, verticalInset: 0 }).top;
  assert.equal(top(0, 25), 79);
  assert.equal(top(80, 25), 104);
  assert.equal(top(340, 25), 200);
  assert.equal(top(340, 0), 175);
  assert.equal(top(340, 25, 'follow'), -261);
  assert.equal(familyLensNormalizePreferences({stickyGap: -3}).stickyGap, 0);
  assert.equal(familyLensNormalizePreferences({stickyGap: 120}).stickyGap, 100);
});

test('非负偏移与旧设置迁移', () => {
  const invalid = familyLensNormalizePreferences({ placement: 'unknown', opacity: 999,
    verticalInset: -40, horizontalInset: 999 });
  assert.deepEqual({ placement: invalid.placement, opacity: invalid.opacity,
    verticalInset: invalid.verticalInset, horizontalInset: invalid.horizontalInset },
  { placement: 'sticky', opacity: 100, verticalInset: 0, horizontalInset: 200 });
  assert.deepEqual({ ...familyLensNormalizePreferences({ placement: 'fixed', fixedTopOffset: 50, rightInset: 30 }) },
    { placement: 'sticky', opacity: 65, verticalInset: 50,
      horizontalInset: 30, stickyGap: 10, showAvatars: true, listShowCopyCount: true, cardShowCopyCount: true,
      listAvatarLimit: 5, cardAvatarLimit: 5 });
  assert.deepEqual({ ...familyLensNormalizePreferences({ placement: 'follow',
    verticalOffset: -46, horizontalOffset: 11 }) },
    { placement: 'follow', opacity: 65, verticalInset: 10,
      horizontalInset: 7, stickyGap: 10, showAvatars: true, listShowCopyCount: true, cardShowCopyCount: true,
      listAvatarLimit: 5, cardAvatarLimit: 5 });
  assert.equal(familyLensNormalizePreferences({ listAvatarLimit: 99 }).listAvatarLimit, 5);
  assert.equal(familyLensNormalizePreferences({ topOffset: 0 }).verticalInset, 0);
});

test('首次使用和恢复默认采用常驻紧凑配置，旧密度不再生效', () => {
  const defaults = { placement: 'sticky', opacity: 65, verticalInset: 50, horizontalInset: 10,
    stickyGap: 10, showAvatars: true, listShowCopyCount: true, cardShowCopyCount: true,
    listAvatarLimit: 5, cardAvatarLimit: 5 };
  assert.deepEqual({ ...familyLensNormalizePreferences(null) }, defaults);
  assert.deepEqual({ ...familyLensNormalizePreferences({ density: 'standard', placement: 'follow',
    verticalInset: 0, showAvatars: false }) }, { ...defaults, placement: 'follow', verticalInset: 0, showAvatars: false });
  assert.equal(familyLensNormalizePreferences({ topOffset: 12 }).placement, 'follow');
});
test('快速滚动、复用图标及末尾收藏夹不影响其他列表行的角标', () => {
  let observe, scroll, settle, badge;
  const frames = new Map();
  const list = {
    isConnected: true, contains: node => node === row,
    closest: () => list, getBoundingClientRect: () => ({ right: 410 }),
    querySelectorAll: selector => selector === '[data-fl-card]' ? [row] : [icon, folderIcon],
  };
  const row = {
    isConnected: true, dataset: {}, style: {}, textContent: '游戏', contains: x => x === icon,
    getBoundingClientRect: () => ({ width: 400, height: 26, left: 0 }),
    querySelector: () => badge, appendChild: node => { badge = node; },
  };
  const folder = { ...row, textContent: '收藏夹 (42)', appendChild: () => assert.fail('收藏夹误挂') };
  const icon = {
    parentElement: row, src: '/assets/10/icon.jpg', currentSrc: '/assets/10/icon.jpg',
    closest: selector => selector.includes('ReactVirtualized') ? list : null,
    getBoundingClientRect: () => ({ width: 20, height: 20, left: 20, top: 80 }),
  };
  const folderIcon = { ...icon, parentElement: folder };
  const doc = {
    documentElement: { appendChild() {} }, getElementById: () => null,
    querySelector: () => list, querySelectorAll: selector => selector.startsWith('img[src*="/assets/') ? [icon, folderIcon] : [],
    createElement: () => ({ dataset: {}, appendChild() {}, remove() { badge = null; } }),
    addEventListener: (type, fn) => { if (type === 'scroll') scroll = fn; }, removeEventListener() {},
  };
  list.contains = node => node === row || node === folder;
  row.closest = icon.closest;
  const win = {
    innerWidth: 1280, innerHeight: 720, location: { hash: '#/library/home' },
    getComputedStyle: () => ({ position: 'relative', overflowX: 'visible', overflowY: 'visible' }),
    MutationObserver: class { constructor(fn) { observe = fn; } observe() {} disconnect() {} },
    requestAnimationFrame(fn) { frames.set(fn, fn); return fn; },
    cancelAnimationFrame: id => frames.delete(id), addEventListener() {}, removeEventListener() {},
  };
  const create = runInNewContext(source + '\ncreateFamilyLensUi', {
    performance, console: { warn: (...args) => assert.fail(args.join(' ')) },
    setInterval() {}, clearInterval() {}, clearTimeout() {},
    setTimeout(fn, ms) { if (ms === 100) settle = fn; return 1; },
  });
  const ui = create({ doc, win });
  ui.setData({ me: { accountId: 1 }, members: [{ accountId: 1 }], apps: [[10, 0, 1], [20, 0, 1]] });
  assert.equal(badge.dataset.flAppid, '10');
  const flush = () => {
    assert.equal(frames.size, 1);
    for (const fn of frames.keys()) { frames.delete(fn); fn(); }
  };
  badge = null;
  for (let i = 0; i < 50; i++) scroll({ target: list });
  flush();
  assert.equal(badge.dataset.flAppid, '10');
  icon.src = '/assets/20/icon.jpg';
  observe([{ target: icon, type: 'attributes', attributeName: 'src' }]);
  flush();
  assert.equal(badge.dataset.flAppid, '20');
  badge = null;
  observe([{ target: row, type: 'childList', addedNodes: [],
    removedNodes: [{ nodeType: 1, matches: selector => selector.includes('.fl-badge') }] }]);
  flush();
  assert.equal(badge.dataset.flAppid, '20');
  badge = null;
  observe([{ target: {}, type: 'childList', addedNodes: [
    { nodeType: 1, matches: () => false, querySelector: () => list },
  ], removedNodes: [] }]);
  flush();
  assert.equal(badge.dataset.flAppid, '20');
  badge = null;
  settle();
  flush();
  assert.equal(badge.dataset.flAppid, '20');
  scroll({ target: list });
  ui.dispose();
  assert.equal(frames.size, 0);
});

test('接下来畅玩单张横版首卡独立挂载，排除详情横幅、收藏拼图和其他同类图片', () => {
  const find = runInNewContext(source + '\nfamilyLensShelfAnchor');
  const rect = { width: 406, height: 190, top: 106 };
  const card = { style: { width: '406px', height: '289px' }, contains: () => true,
    getBoundingClientRect: () => ({ ...rect, height: 289 }) };
  const item = { firstElementChild: {}, parentElement: { closest: () => ({}) } };
  card.parentElement = item;
  const img = { parentElement: card, src: '/assets/42/header.jpg', closest: () => item };
  assert.equal(find(img, rect), card);
  assert.equal(find(img, { ...rect, width: 192, height: 289 }), null);
  assert.equal(find(img, { ...rect, width: 200, height: 94 }), null);
  assert.equal(find({ closest: () => null }, rect), null);
  const keys = new Set();
  const feature = { isShelfFeature: true, key: 'header', rect, img };
  assert.equal(familyLensKeepCards([feature], keys, 400, null).length, 1);
  assert.equal(familyLensKeepCards([feature], keys, 400, 42).length, 0);
  assert.equal(keys.size, 0);
});
