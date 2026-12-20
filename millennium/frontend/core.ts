// ⚠️ 自动生成，请勿直接编辑。
// 来源：src/ui/core.js
// 重新生成：node millennium/scripts/sync-core.mjs
//
// @ts-nocheck —— 这段代码是从已在免安装原型上验证过的 JS 原样搬来的，
// 不做类型标注（host 参数是运行时注入的宿主对象）。
// Steam 家庭库透视 —— 与宿主无关的界面核心。
//
// `createFamilyLensUi(host)` 只通过 host 访问外界，因此同一份代码可以用在两种宿主上：
//   · 免安装原型：host.doc = Steam 主窗口的 document（经 CDP 注入到那个上下文）
//   · Millennium 插件：host.doc = g_PopupManager 拿到的主窗口 document（跑在 SharedJSContext）
// 所有类名以 fl- 开头，不改动 Steam 自身样式（仅按需补 position:relative）。

// 纯逻辑单独保留，便于脱离 Steam 界面做回归测试。
function familyLensAllowedIds(appIndex, selectedMembers, mode, ownedByIds) {
  const ids = new Set();
  for (const appid of appIndex.keys()) {
    if (!selectedMembers.length) {
      ids.add(appid);
      continue;
    }
    const owners = ownedByIds(appid);
    if (mode === 'intersection'
      ? selectedMembers.every((id) => owners.includes(id))
      : selectedMembers.some((id) => owners.includes(id))) ids.add(appid);
  }
  return ids;
}

// Steam 为非 Steam 快捷方式保留 32 位 AppID 的最高位；也兼容宿主给出的有符号形式。
function familyLensIsNonSteamId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < -0x80000000 || id > 0xffffffff) return false;
  const unsigned = id < 0 ? id + 0x100000000 : id;
  return unsigned >= 0x80000000;
}

function familyLensKeepNonSteam(selectedMembers, mode, meId) {
  if (!selectedMembers.length) return true;
  return meId != null && selectedMembers.includes(meId) &&
    (mode === 'union' || selectedMembers.length === 1);
}

function familyLensAllowsAppId(appid, allowedIds, selectedMembers, mode, meId) {
  return allowedIds.has(appid) ||
    (familyLensKeepNonSteam(selectedMembers, mode, meId) && familyLensIsNonSteamId(appid));
}

function familyLensNextSelection(selectedMembers, mode, value) {
  if (value === null) return { members: [], mode: 'union' };
  const members = selectedMembers.includes(value)
    ? selectedMembers.filter((id) => id !== value) : [...selectedMembers, value];
  return { members, mode: !members.length || mode !== 'intersection' ? 'union' : 'intersection' };
}

function familyLensNextMode(selectedMembers, mode, value) {
  if (value === 'all') return { members: [], mode: 'union' };
  if (!selectedMembers.length || (value !== 'union' && value !== 'intersection')) {
    return { members: selectedMembers, mode };
  }
  return { members: selectedMembers,
    mode: value === 'intersection' && mode === 'intersection' ? 'union' : value };
}

function familyLensMergeHomeIds(original, current, validIds) {
  const merged = original.filter((id) => validIds.has(id) || familyLensIsNonSteamId(id));
  const seen = new Set(merged);
  for (const id of current) {
    if ((validIds.has(id) || familyLensIsNonSteamId(id)) && !seen.has(id)) {
      merged.push(id);
      seen.add(id);
    }
  }
  return merged;
}

// 「接下来畅玩」首项由横幅和下方操作区组成，整架通常只有一张这种卡。
function familyLensShelfAnchor(img, rect) {
  if (rect.width < 150 || rect.height < 65 || rect.width < rect.height * 1.6 ||
      rect.width > rect.height * 2.5) return null;
  const item = img.closest('[role="listitem"]');
  if (!item || !item.parentElement?.closest('[aria-label]')) return null;
  // 最近游戏的日期标签可能排在卡片之前。
  let card = img.parentElement;
  while (card && card.parentElement !== item) card = card.parentElement;
  if (!card?.contains(img) || !card.style.width || !card.style.height) return null;
  const bounds = card.getBoundingClientRect();
  if (Math.abs(bounds.width - rect.width) > bounds.width * 0.12 ||
      bounds.height < rect.height * 0.9 || bounds.height > rect.height * 2 ||
      Math.abs(bounds.top - rect.top) > 16) return null;
  return card;
}

function familyLensKeepCards(raw, knownCardKeys, libraryRightEdge, detailAppId) {
  const counts = new Map();
  for (const card of raw) {
    if (!card.isShelfFeature) counts.set(card.key, (counts.get(card.key) || 0) + 1);
  }
  return raw.filter((card) => {
    // 云同步异常、选中等状态会改变行类名，已识别的库列表行不要求有三个同类样本。
    if (card.isShelfFeature) return detailAppId === null;
    if (card.isLibraryRow) return true;
    if (counts.get(card.key) >= 3) {
      knownCardKeys.add(card.key);
      return true;
    }
    if (knownCardKeys.has(card.key)) return true;
    const src = card.img.currentSrc || card.img.src || '';
    const r = card.rect;
    // 收藏夹里只有一两款游戏时也要识别；排除详情页配图和左侧小图标。
    return detailAppId === null && libraryRightEdge > 0 && r.left >= libraryRightEdge &&
      r.width >= 80 && r.width <= 320 && r.height >= 120 &&
      r.height >= r.width * 1.2 && /library_600x900|library_capsule/.test(src);
  });
}

function familyLensNormalizePreferences(value) {
  const raw = value && typeof value === 'object' ? value : {};
  const placement = !raw.placement && (raw.topOffset != null || raw.verticalOffset != null) ? 'follow'
    : ['follow', 'sticky', 'hidden'].includes(raw.placement) ? raw.placement : 'sticky';
  const number = (input, fallback, min, max) => Number.isFinite(Number(input))
    ? Math.min(max, Math.max(min, Math.round(Number(input)))) : fallback;
  // 新键只表达从右上角向左/下的距离；旧版有正负偏移，按当前模式迁移并钳到可表示范围。
  const oldVertical = Number(raw.verticalOffset);
  const legacyVertical = Number.isFinite(oldVertical) && raw.verticalOffset != null
    ? oldVertical + (placement === 'follow' ? 56 : 8)
    : raw.placement === 'fixed' ? Number(raw.fixedTopOffset)
      : Number(raw.topOffset);
  const oldHorizontal = Number(raw.horizontalOffset);
  const legacyHorizontal = Number.isFinite(oldHorizontal) && raw.horizontalOffset != null
    ? 18 - oldHorizontal : Number(raw.rightInset);
  return {
    placement,
    opacity: number(raw.opacity, 65, 65, 100),
    verticalInset: number(raw.verticalInset, Number.isFinite(legacyVertical) ? legacyVertical : 50, 0, 240),
    horizontalInset: number(raw.horizontalInset, Number.isFinite(legacyHorizontal) ? legacyHorizontal : 10, 0, 200),
    stickyGap: number(raw.stickyGap, 10, 0, 100),
    showAvatars: raw.showAvatars !== false,
    listShowCopyCount: raw.listShowCopyCount !== false,
    cardShowCopyCount: raw.cardShowCopyCount !== false,
    listAvatarLimit: number(raw.listAvatarLimit, 5, 1, 5),
    cardAvatarLimit: number(raw.cardAvatarLimit, 5, 1, 5),
  };
}

// 商店标签只用于展示，不覆盖许可数据或改变持有统计。
function familyLensBadgeStatus(info) {
  if (info.isDemo) return 'Demo';
  if (info.isFree === true || info.freeToPlayTag) return '免费';
  if (info.excludedFromSharing === true) return '非共享';
  return '';
}

function familyLensBadgeLabel(info, lenders) {
  const status = familyLensBadgeStatus(info);
  if (status) return status;
  const copies = info.copies || 1;
  if (copies > 1 && !Array.isArray(lenders)) return lenders === null ? '查询失败' : '查询中';
  return (info.owner === 0 && !lenders?.length ? 1 : copies) + ' 份';
}

function familyLensShouldShowBadgeCount(wide, hasStatus, unresolved, preferences) {
  return (wide ? preferences.listShowCopyCount : preferences.cardShowCopyCount) || hasStatus || unresolved;
}

function familyLensBadgeAvatarLimit(wide, preferences) {
  return wide ? preferences.listAvatarLimit : preferences.cardAvatarLimit;
}

// 0 表示已确认不在游戏页，null 表示老客户端未提供路由。
function familyLensDetailRoute(path, hash) {
  const route = path || String(hash || '').replace(/^#/, '');
  const match = /^\/library\/app\/(\d+)(?:[/?#]|$)/.exec(route);
  if (match) return Number(match[1]);
  return /^\/library(?:[/?#]|$)/.test(route) ? 0 : null;
}

// Steam 桌面详情页把更换封面和徽标的两个控件放在封面容器内。
// 只用它们定位容器，不读取文件。没有可用路由时才参考选中项和图片。
function familyLensDetailContainer(doc, win, routeId, selection) {
  if (routeId === 0) return null;
  for (const input of doc.querySelectorAll('input[name="fileuploadhero"]')) {
    const hero = input.parentElement;
    if (!hero?.querySelector('input[name="fileuploadlogo"]')) continue;
    const rect = hero.getBoundingClientRect();
    if (rect.width < 240 || rect.height < 60 || win.getComputedStyle(hero).visibility === 'hidden') continue;
    const image = hero.querySelector('img[src*="/assets/"][src*="library_hero"],img[src*="/assets/"][src*="/logo"]');
    const assetId = Number(/\/assets\/(\d+)\//.exec(image?.src || '')?.[1]);
    const appid = routeId || assetId || Number(selection);
    if (assetId && routeId && assetId !== routeId) continue;
    if (Number.isSafeInteger(appid) && appid > 0) return { appid, hero };
  }
  return null;
}

// Steam 将固定操作栏放在滚动容器的包装层之前。只测量外部兄弟节点，
// 滚动内容中的好友、笔记等栏目即便恰好经过顶端，也不能成为吸附目标。
function familyLensActionBarBottom(viewport, heroRect, headerBottom, win) {
  let branch = viewport;
  for (let depth = 0; branch && depth < 4; depth++, branch = branch.parentElement) {
    const bar = branch.previousElementSibling;
    if (!bar) continue;
    const rect = bar.getBoundingClientRect();
    if (rect.height < 30 || rect.height > 170 || Math.abs(rect.top - headerBottom) > 5 ||
        Math.abs(rect.right - heroRect.right) > 24 || rect.width < heroRect.width * 0.85 ||
        rect.width > heroRect.width + 24) continue;
    const style = win.getComputedStyle(bar);
    if (!['absolute', 'fixed', 'sticky'].includes(style.position)) continue;
    if (style.visibility === 'hidden' || Number(style.opacity) === 0 || Number(style.zIndex) < 0)
      return headerBottom;
    return rect.bottom;
  }
  return headerBottom;
}

function familyLensPanelGeometry(heroRect, viewport, panelHeight, preferences) {
  const p = familyLensNormalizePreferences(preferences);
  const headerBottom = Math.max(0, viewport.headerBottom ?? viewport.occlusionBottom ?? 0);
  const occlusionBottom = Math.max(headerBottom, viewport.occlusionBottom ?? headerBottom);
  // 垂直偏移属于封面。吸附后不再把同一段间距加到顶栏或操作栏下。
  const coverTop = heroRect.top + p.verticalInset;
  // 初始偏移小于吸附间距时，随滚动逐渐留出空隙，避免封面初始位置被推低。
  const gap = Math.min(p.stickyGap, p.verticalInset + Math.max(0, headerBottom - heroRect.top));
  const top = Math.round(p.placement === 'sticky' ? Math.max(coverTop, occlusionBottom + gap) : coverTop);
  const right = Math.max(0, Math.round(viewport.width - heroRect.right + p.horizontalInset));
  // 仅随封面真正滚入主顶栏时才裁切；调整非负偏移不会凭空切掉面板顶部。
  const clipTop = p.placement === 'follow' && heroRect.top < headerBottom
    ? Math.max(0, Math.ceil(headerBottom - top)) : 0;
  const hidden = p.placement === 'hidden' ||
    (p.placement === 'follow' &&
      (heroRect.bottom <= headerBottom || heroRect.top >= viewport.height || top + panelHeight <= headerBottom)) ||
    (p.placement === 'sticky' && heroRect.top >= viewport.height);
  return { top, right, clipTop, hidden };
}

function familyLensTooltipGeometry(anchor, size, viewport) {
  const margin = 8;
  const left = Math.max(margin, Math.min(
    Math.round(anchor.left + anchor.width / 2 - size.width / 2),
    viewport.width - size.width - margin,
  ));
  const below = Math.round(anchor.bottom + margin);
  const top = below + size.height <= viewport.height - margin
    ? below : Math.max(margin, Math.round(anchor.top - size.height - margin));
  return { left, top };
}

function familyLensFindHeaderHost(doc) {
  const viewportWidth = doc.defaultView?.innerWidth || doc.documentElement?.clientWidth || 0;
  const valid = (element) => {
    const r = element.getBoundingClientRect();
    return r.width >= 160 && r.height >= 20 && r.height <= 125 &&
      (!viewportWidth || r.width >= viewportWidth * .65) &&
      r.top >= -40 && r.top <= 80 && r.bottom >= 20 && r.bottom <= 140 &&
      (!viewportWidth || r.right >= viewportWidth - 32);
  };
  const choose = (element, selector) => {
    for (let node = element; node && node !== doc.body && node !== doc.documentElement; node = node.parentElement) {
      if (valid(node)) {
        const kind = node.getBoundingClientRect().height > 55 ? 'topbar' : 'nav';
        return { element: node, kind, selector };
      }
    }
    return null;
  };
  const candidates = [
    '.TopBar .SuperNavBar .SuperNav', '.TopBar .SuperNavBar',
    '.TopBar [class*="SuperNav"]', '[class*="TopBar"] [class*="SuperNavBar"]',
    '[class*="SuperNavBar"]', '.TopBar', '[class*="TopBar"]',
  ];
  for (const selector of candidates) {
    for (const element of doc.querySelectorAll(selector)) {
      const host = choose(element, selector);
      if (host) return host;
    }
  }
  // 新版 Steam 使用混淆类名与嵌套 div。只在导航行左侧取样，避免逐个遍历游戏节点。
  for (const x of [100, 145, 220]) {
    const stack = doc.elementsFromPoint?.(x, 46) || [];
    for (const node of stack) {
      if (node === doc.body || node === doc.documentElement || node.closest?.('#fl-bar')) continue;
      const rect = node.getBoundingClientRect();
      if (rect.top < 15 || rect.top > 55 || rect.height < 24 || rect.height > 52) continue;
      const labels = Array.from(node.children || [], (child) => (child.textContent || '').trim());
      if (!labels.some((s) => /^(库|庫|library)$/i.test(s)) ||
          !labels.some((s) => /^(商店|社区|社群|store|community)$/i.test(s))) continue;
      const host = choose(node, 'steam-menu-row');
      if (host) return host;
    }
  }
  for (const element of doc.querySelectorAll('a,button,[role="link"],[role="button"]')) {
    if (!/^(库|LIBRARY)$/i.test((element.textContent || '').trim())) continue;
    const host = choose(element, 'library-nav-ancestor');
    if (host) return host;
  }
  return null;
}

function familyLensAvatarSources(raw, accountId) {
  const sources = [];
  const avatar = String(raw || '').trim();
  if (/^[0-9a-f]{40}$/i.test(avatar)) sources.push(`https://avatars.steamstatic.com/${avatar}_medium.jpg`);
  else if (/^https:\/\/(?:[a-z0-9-]+\.)*steamstatic\.com\//i.test(avatar) ||
           /^https:\/\/steamloopback\.host\/avatarcache\//i.test(avatar)) sources.push(avatar);
  if (/^\d+$/.test(String(accountId))) {
    const id = BigInt(accountId);
    if (id > 0n) {
      const steamId = id >= 76561197960265728n ? id : id + 76561197960265728n;
      const local = `https://steamloopback.host/avatarcache/${steamId}.png`;
      if (!sources.includes(local)) sources.push(local);
    }
  }
  return sources;
}

function familyLensMemberVisualKey(member) {
  return `${member.accountId}:${member.avatar || ''}:${member.nickname || ''}:${member.name || ''}`;
}

function createFamilyLensUi(host) {
  const doc = host.doc;
  const win = host.win;
  const NS = (host.meta && host.meta.namespace) || '__FAMILY_LENS__';
  const VERSION = 85;
  const ACCOUNT_BASE = 76561197960265728n;

  function makeAvatar(raw, accountId, label, fallbackClass = '') {
    const initials = doc.createElement('span');
    initials.className = fallbackClass;
    initials.textContent = label || '?';
    const sources = familyLensAvatarSources(raw, accountId === 'me' ? state.data?.me?.accountId : accountId);
    if (!sources.length) return initials;
    const img = doc.createElement('img');
    img.referrerPolicy = 'no-referrer';
    img.draggable = false;
    let sourceIndex = 0;
    img.onerror = () => {
      sourceIndex++;
      if (sourceIndex < sources.length) img.src = sources[sourceIndex];
      else img.replaceWith(initials);
    };
    img.src = sources[0];
    return img;
  }

  const state = {
    version: VERSION,
    data: null, // 来自 SharedJSContext 的快照
    lenders: {}, // appid -> [{ accountId, preferred }]
    selectedMembers: [], // 多选成员；空数组=全部
    filterMode: 'union', // 未选成员=全部；选中时 union=总共持有，intersection=共同持有
    appIndex: new Map(), // appid -> { owner, copies, canonicalType, isFree, excludedFromSharing }
    freeStatuses: new Map(), // 已向 Steam 详情接口确认的免费标记，跨快照保留
    sharingStatuses: new Map(), // Steam 明确标记「不可家庭共享」的状态
    memberIndex: new Map(), // accountId -> member
    preferences: familyLensNormalizePreferences(null),
    preferencesAccountId: null,
    lastDataAt: 0,
    dataVersion: 0,
    dataFingerprint: '',
    lendersVersion: 0,
    stats: { badges: 0, cards: 0, filterHits: 0 },
  };

  // ---------------------------------------------------------------- 样式
  const STYLE_ID = 'fl-style';
  const CSS = `
    :is(.fl-bar,.fl-panel,.fl-badge,.fl-native-group,.fl-settings-overlay,.fl-member-tooltip,.fl-toast){
      --fl-blue:#1a9fff;--fl-muted:#b8bcbf;--fl-control:#3d4450;--fl-bg:#23262e;
      font-family:"Motiva Sans","Motiva Sans fallback",Arial,"Microsoft YaHei",sans-serif;
      color:#dcdedf;box-sizing:border-box;font-variant-numeric:tabular-nums;}
    .fl-badge{position:absolute;top:5px;right:5px;z-index:40;display:flex;align-items:center;
      padding:2px;gap:4px;border-radius:2px;background:rgba(14,20,27,.92);box-shadow:0 1px 3px #0006;
      pointer-events:none;font-size:11px;line-height:16px;white-space:nowrap;}
    .fl-badge.fl-badge-row{top:50%;transform:translateY(-50%);right:8px;background:#0e141b80;box-shadow:none;}
    .fl-avatars{display:flex;align-items:center;gap:1px;}
    .fl-avatars img,.fl-avatars .fl-more{width:16px;height:16px;display:grid;place-items:center;
      object-fit:cover;background:#3d4450;color:#fff;font-size:10px;border-radius:1px;}
    .fl-badge-row .fl-avatars>*+*{margin-left:-3px;box-shadow:-1px 0 #171d25;}
    .fl-count{padding-right:3px;font-weight:500;}
    .fl-badge.is-multi .fl-count{color:#75c9ff;}
    .fl-bar{position:fixed;top:36px;right:12px;height:42px;z-index:100000;display:flex;align-items:center;
      gap:5px;padding:1px 8px;background:#171d25;max-width:calc(100% - 500px);overflow-x:auto;scrollbar-width:none;
      font-size:12px;white-space:nowrap;-webkit-app-region:no-drag;}
    .fl-bar.fl-header{position:absolute;top:0;right:0;background:transparent;}
    .fl-bar.fl-header.fl-header-topbar{top:auto;bottom:0;}
    .fl-bar::-webkit-scrollbar{display:none;}
    .fl-bar .fl-title{color:var(--fl-muted);margin-right:4px;user-select:none;}
    .fl-bar button,.fl-native-group button,.fl-settings-dialog button{
      box-sizing:border-box;border:0;border-radius:2px;cursor:pointer;font:inherit;color:#dcdedf;
      background:var(--fl-control);transition:background-color .12s,color .12s;}
    .fl-bar button{position:relative;flex:none;isolation:isolate;-webkit-app-region:no-drag;
      pointer-events:auto;background:#ffffff12;height:30px;padding:0 10px;}
    .fl-bar button .fl-hit{position:absolute;inset:0;z-index:2;cursor:inherit;pointer-events:auto;-webkit-app-region:no-drag;}
    .fl-bar button:hover:not(:disabled),.fl-native-group button:hover:not(:disabled),.fl-settings-dialog button:hover{
      color:white;background:#596472;}
    .fl-bar button.fl-on,.fl-native-group .fl-mode.fl-on{background:#234b70;color:white;box-shadow:inset 0 -2px var(--fl-blue);}
    .fl-bar button.fl-chip:not(.fl-all){display:grid;grid-template-rows:26px 12px;justify-items:center;
      width:32px;height:40px;padding:1px 0;overflow:hidden;background:transparent;}
    .fl-bar .fl-chip:not(.fl-all) + .fl-chip{margin-left:-3px;}
    .fl-chip img,.fl-chip .fl-avatar-initial{display:grid;place-items:center;width:26px;height:26px;
      object-fit:cover;background:var(--fl-control);pointer-events:none;user-select:none;}
    .fl-chip .fl-n{width:100%;text-align:center;line-height:12px;font-size:10px;color:var(--fl-muted);pointer-events:none;}
    .fl-bar button.fl-chip.fl-on:not(.fl-all){background:var(--fl-blue);box-shadow:none;}
    .fl-chip:hover .fl-n,.fl-chip.fl-on .fl-n{color:white;}
    .fl-bar .fl-settings-button{display:grid;place-items:center;width:32px;padding:0;color:#a9b2bf;}
    .fl-settings-button svg{width:18px;height:18px;pointer-events:none;}
    .fl-mode:disabled{opacity:.48;cursor:default;}
    :is(.fl-bar,.fl-settings-dialog,.fl-native-group) :is(button,select,input):focus-visible{outline:2px solid #66c0f4;outline-offset:-2px;}
    .fl-member-tooltip,.fl-toast{position:fixed;z-index:100001;max-width:min(320px,95vw);
      padding:9px 13px;background:#303743;box-shadow:0 3px 14px #0009;border-radius:2px;
      font-size:13px;line-height:1.5;overflow-wrap:anywhere;white-space:normal;pointer-events:none;}
    .fl-member-tooltip strong{display:block;color:#66c0f4;margin-bottom:2px;font-weight:500;}
    .fl-toast{bottom:54px;left:50%;transform:translateX(-50%);border-left:3px solid var(--fl-blue);}
    .fl-panel{position:fixed;z-index:50;pointer-events:none;width:min(242px,90vw);padding:8px 10px;
      background:rgba(27,32,40,var(--fl-panel-opacity,.65));box-shadow:0 3px 12px #0006;
      border-radius:2px;font-size:12px;line-height:1.4;text-shadow:0 1px 2px #0008;}
    .fl-panel h4{margin:0;font-weight:500;color:white;font-size:13px;}
    .fl-panel .fl-sub{color:#c0cad5;font-size:11px;margin:2px 0 4px;padding-bottom:4px;border-bottom:1px solid #ffffff21;}
    .fl-panel .fl-restrict{margin:6px 0;color:#ffd55f;font-size:12px;line-height:1.5;}
    .fl-holder{display:flex;align-items:center;gap:6px;padding:1px 0;overflow-wrap:anywhere;}
    .fl-holder img,.fl-holder .fl-initial{width:18px;height:18px;flex:none;display:grid;place-items:center;background:#3d4450;}
    .fl-panel.fl-no-avatars .fl-holder > :first-child:not(:last-child){display:none;}
    .fl-settings-overlay{position:fixed;inset:0;z-index:100002;display:flex;align-items:center;justify-content:center;
      background:#0009;font-size:14px;line-height:1.4;-webkit-app-region:no-drag;}
    .fl-settings-dialog{box-sizing:border-box;width:min(520px,94vw);max-height:calc(100vh - 32px);overflow-y:auto;
      padding:20px 24px;background:linear-gradient(145deg,#303946,#23262e 42%);box-shadow:0 12px 44px #000b;
      border-top:2px solid var(--fl-blue);scrollbar-color:#67707b transparent;}
    .fl-settings-head,.fl-settings-footer{display:flex;align-items:center;justify-content:space-between;gap:14px;}
    .fl-settings-head h3{margin:0;font-weight:500;font-size:20px;color:white;}
    .fl-settings-head button{background:transparent;padding:0;width:30px;height:30px;font-size:24px;line-height:1;}
    .fl-settings-dialog h4{margin:17px 0 5px;font-size:13px;font-weight:500;color:#66c0f4;}
    .fl-settings-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:38px;
      padding:3px 12px;margin:2px 0;background:#ffffff08;}
    .fl-settings-row:hover{background:#ffffff0f;}
    .fl-settings-row select,.fl-settings-footer button{font:inherit;background:var(--fl-control);color:white;
      border:0;border-radius:2px;padding:6px 10px;cursor:pointer;}
    .fl-settings-row select{width:44%;color-scheme:dark;}
    .fl-settings-row select:hover{background:#505967;}
    .fl-settings-row .fl-range-control{display:grid;grid-template-columns:minmax(0,1fr) 54px 18px;align-items:center;
      gap:6px;width:44%;}
    .fl-settings-row input{appearance:none;-webkit-app-region:no-drag;cursor:pointer;margin:0;}
    .fl-settings-row input[type=range]{width:100%;height:5px;background:linear-gradient(to right,var(--fl-blue) var(--fill),#10151c var(--fill));border-radius:3px;}
    .fl-settings-row input[type=range]::-webkit-slider-thumb{appearance:none;background:#dcdedf;width:14px;height:14px;border-radius:50%;box-shadow:0 1px 4px #0006;}
    .fl-settings-row input[type=range]:hover::-webkit-slider-thumb{background:white;}
    .fl-settings-row:has(:disabled){opacity:.45;}
    .fl-settings-row input:disabled{cursor:default;}
    .fl-settings-row input[type=number]{box-sizing:border-box;width:100%;height:28px;background:#161b22;border:1px solid #ffffff26;
      color:white;font:inherit;text-align:center;cursor:text;padding:0 3px;border-radius:2px;user-select:text;}
    .fl-settings-row input[type=number]::-webkit-inner-spin-button{appearance:none;}
    .fl-settings-row input[type=number]:focus{outline:1px solid var(--fl-blue);}
    .fl-range-unit{color:#b6c2d0;font-size:12px;}
    .fl-settings-row label{display:flex;align-items:center;cursor:pointer;padding:6px 0;}
    .fl-settings-row input[type=checkbox]{width:34px;height:18px;border-radius:12px;background:#111820;padding:3px;}
    .fl-settings-row input[type=checkbox]:checked{background:var(--fl-blue);}
    .fl-settings-row input[type=checkbox]::before{content:"";display:block;width:12px;height:12px;background:#fff;border-radius:50%;transition:transform .12s;}
    .fl-settings-row input[type=checkbox]:checked::before{transform:translateX(16px);}
    .fl-settings-footer{margin-top:16px;}
    .fl-settings-footer button{flex:none;}
    .fl-settings-note{font-size:12px;color:var(--fl-muted);margin:0;line-height:1.55;}
    .fl-native-group{display:flex;flex-direction:column;min-width:130px;max-width:186px;font-size:12px;}
    .fl-native-group .fl-native-label{margin-bottom:7px;color:var(--fl-muted);}
    .fl-native-group .fl-mode{padding:4px 9px;}
    .fl-native-group .fl-person{display:flex;align-items:center;gap:6px;padding:4px;text-align:left;width:100%;background:transparent;}
    .fl-native-group .fl-person.fl-on{background:#234b70;color:white;}
    .fl-person img,.fl-person .fl-initial{width:18px;height:18px;flex:none;display:grid;place-items:center;background:#3d4450;}
    .fl-person .fl-box{display:grid;place-items:center;width:14px;height:14px;flex:none;background:#0e141b;}
    .fl-person.fl-on .fl-box{background:var(--fl-blue);}
    [data-fl-hidden="1"]{visibility:hidden !important;pointer-events:none !important;}
    @media(max-width:1180px){
      .fl-bar{gap:3px;padding:1px 4px;}
      .fl-bar .fl-title{display:none;}
      .fl-bar button.fl-chip:not(.fl-all){width:28px;}
      .fl-bar .fl-chip:not(.fl-all) + .fl-chip{margin-left:-1px;}
      .fl-bar button{padding:0 6px;}
    }
    @media(max-width:920px){.fl-bar{max-width:calc(100% - 310px);}}
    @media(max-width:500px){.fl-settings-dialog{padding:14px;}.fl-settings-row{font-size:12px;padding:3px 6px;}}
  `;

  /**
   * 注入样式。注意不能只在"元素不存在"时创建：注入器热重载新版本时，
   * 如果旧样式表还在，新的 CSS 就永远进不去（曾经因此让筛选样式完全失效）。
   * 这里用版本号做指纹，版本一变就重写内容。
   */
  function ensureStyle() {
    let style = doc.getElementById(STYLE_ID);
    if (!style) {
      style = doc.createElement('style');
      style.id = STYLE_ID;
      (doc.head || doc.documentElement).appendChild(style);
    }
    if (style.dataset.flCss !== String(VERSION)) {
      style.textContent = CSS;
      style.dataset.flCss = String(VERSION);
    }
  }

  // ---------------------------------------------------------------- 数据
  function preferencesKey(accountId) {
    return `familyLens.preferences.v1.${accountId}`;
  }

  function loadPreferences(accountId) {
    state.preferencesAccountId = accountId;
    try {
      state.preferences = familyLensNormalizePreferences(
        JSON.parse(win.localStorage.getItem(preferencesKey(accountId)) || 'null'),
      );
    } catch (e) {
      state.preferences = familyLensNormalizePreferences(null);
    }
  }

  function updatePreferences(patch) {
    state.preferences = familyLensNormalizePreferences({ ...state.preferences, ...patch });
    if (state.preferencesAccountId) {
      try {
        win.localStorage.setItem(preferencesKey(state.preferencesAccountId), JSON.stringify(state.preferences));
      } catch (e) { /* 存储不可用时本次会话仍生效 */ }
    }
    schedulePanelPosition();
    scheduleRender();
  }

  function setData(data) {
    const fingerprint = JSON.stringify([data.me, data.members, data.apps]);
    if (state.data && fingerprint === state.dataFingerprint) {
      state.lastDataAt = Date.now();
      return { ok: true, unchanged: true, apps: state.appIndex.size, members: state.memberIndex.size };
    }
    state.data = data;
    state.dataFingerprint = fingerprint;
    state.lastDataAt = Date.now();
    state.dataVersion++;
    state.appIndex = new Map();
    for (const [appid, owner, copies, canonicalType, isFree, excludedFromSharing, isDemo, freeToPlayTag] of data.apps || []) {
      const id = Number(appid);
      if (typeof isFree === 'boolean') state.freeStatuses.set(id, isFree);
      if (typeof excludedFromSharing === 'boolean') state.sharingStatuses.set(id, excludedFromSharing);
      state.appIndex.set(id, {
        owner: Number(owner) || 0,
        copies: Number(copies) || 1,
        // 旧快照没有类型字段时保持旧行为，避免宿主升级不同步时把计数清空。
        canonicalType: Number(canonicalType) || 1,
        isDemo: isDemo === true,
        freeToPlayTag: freeToPlayTag === true,
        isFree: state.freeStatuses.get(id) ?? null,
        excludedFromSharing: state.sharingStatuses.get(id) ?? null,
      });
    }
    state.memberIndex = new Map();
    for (const m of data.members || []) state.memberIndex.set(m.accountId, m);
    if (state.preferencesAccountId !== (data.me?.accountId ?? null)) {
      loadPreferences(data.me?.accountId ?? null);
    }
    scheduleRender(true);
    return { ok: true, apps: state.appIndex.size, members: state.memberIndex.size };
  }

  function setLenders(map) {
    let changed = false;
    for (const [appid, lenders] of Object.entries(map || {})) {
      if (JSON.stringify(state.lenders[appid]) === JSON.stringify(lenders)) continue;
      state.lenders[appid] = lenders;
      changed = true;
    }
    if (!changed) return Object.keys(state.lenders).length;
    state.lendersVersion++;
    scheduleRender(true);
    return Object.keys(state.lenders).length;
  }

  const freeRequests = new Set();
  const freeRetry = new Map(); // appid -> { attempts, nextAt }
  const freeQueue = [];
  let freeActive = 0;

  function pumpFreeRequests() {
    if (disposed) return;
    while (freeActive < 12 && freeQueue.length) {
      const appid = freeQueue.shift();
      freeActive++;
      Promise.resolve()
        .then(() => host.requestFreeStatus(appid))
        .then((result) => {
          if (disposed) return;
          const info = state.appIndex.get(appid);
          const isFree = typeof result === 'boolean' ? result : result?.isFree;
          const excluded = result?.excludedFromSharing;
          let changed = false;
          if (info && typeof isFree === 'boolean' && info.isFree !== isFree) {
            info.isFree = isFree;
            state.freeStatuses.set(appid, isFree);
            changed = true;
          }
          if (info && typeof excluded === 'boolean' && info.excludedFromSharing !== excluded) {
            info.excludedFromSharing = excluded;
            state.sharingStatuses.set(appid, excluded);
            changed = true;
          }
          if (changed) {
            state.dataVersion++;
            scheduleRender();
          }
          if (typeof isFree !== 'boolean' || typeof excluded !== 'boolean') {
            const attempts = (freeRetry.get(appid)?.attempts || 0) + 1;
            freeRetry.set(appid, { attempts, nextAt: Date.now() + 2000 * 2 ** (attempts - 1) });
          } else freeRetry.delete(appid);
        })
        .catch(() => {
          if (disposed) return;
          const attempts = (freeRetry.get(appid)?.attempts || 0) + 1;
          freeRetry.set(appid, { attempts, nextAt: Date.now() + 2000 * 2 ** (attempts - 1) });
        })
        .finally(() => {
          freeActive--;
          freeRequests.delete(appid);
          if (!disposed) pumpFreeRequests();
        });
    }
  }

  function requestFreeStatus(appid) {
    if (disposed) return;
    const info = state.appIndex.get(appid);
    const retry = freeRetry.get(appid);
    if (!host.requestFreeStatus || !info || (info.canonicalType !== 1 && info.canonicalType !== 2) || (info.isFree !== null && info.excludedFromSharing !== null) || freeRequests.has(appid) || (retry && (retry.attempts >= 3 || retry.nextAt > Date.now()))) return;
    freeRequests.add(appid);
    freeQueue.push(appid);
    pumpFreeRequests();
  }

  let ownedCountsCache = { key: '', value: null };

  /**
   * 每个成员「拥有」的游戏和软件数。
   *
   * 规则：
   *  1. 一个游戏多人都有就各算一份（不是只算 Steam 选定的主所有者）。
   *  2. 计入 Steam 标记为游戏（1）或软件（2）的条目；专用服务器和原声不混入。
   *  3. 免费应用以 Steam 的 bIsFreeApp 为准，不把 `number_of_copies` 当作可借副本。
   */
  function ownedCounts() {
    const key = `${state.dataVersion}|${state.lendersVersion}`;
    if (ownedCountsCache.key === key) return ownedCountsCache.value;

    const counts = Object.create(null);
    const freebies = Object.create(null);
    const unverified = { pending: 0, failed: 0 };
    const meId = state.data?.me?.accountId ?? null;

    for (const [appid, info] of state.appIndex) {
      const lenders = state.lenders[appid];
      if (info.canonicalType !== 1 && info.canonicalType !== 2) continue;
      if (info.isFree === true) {
        if (meId !== null) freebies[meId] = (freebies[meId] || 0) + 1;
        continue;
      }
      if (info.copies > 1 && !Array.isArray(lenders)) {
        unverified[lenders === null ? 'failed' : 'pending']++;
        continue;
      }
      const lenderIds = Array.isArray(lenders)
        ? lenders.map((l) => l.accountId).filter((id) => state.memberIndex.has(id))
        : [];

      if (info.owner === 0) {
        /*
         * 注意不能「先给自己 +1 再遍历 lenders」：自己名下时
         * GetAvailableLenders 也可能返回当前账号，
         * 那样自己会被算两遍。直接以 lenders 为准，它为空才退回自己。
         */
        const ids = lenderIds.length ? lenderIds : meId !== null ? [meId] : [];
        for (const id of ids) counts[id] = (counts[id] || 0) + 1;
        continue;
      }

      const ids = lenderIds.length ? lenderIds : [info.owner];
      for (const id of ids) {
        if (!state.memberIndex.has(id)) continue;
        counts[id] = (counts[id] || 0) + 1;
      }
    }

    const value = { counts, freebies, unverified };
    ownedCountsCache = { key, value };
    return value;
  }

  /** 某游戏在家庭库里的持有者（账号 ID 列表）。 */
  function holderIds(appid) {
    const info = state.appIndex.get(appid);
    const meId = state.data?.me?.accountId;
    if (info?.isFree === true) return meId != null && state.memberIndex.has(meId) ? [meId] : [];
    const withLenders = state.lenders[appid];
    const raw =
      Array.isArray(withLenders) && withLenders.length
        ? withLenders.map((l) => l.accountId)
        : info && info.owner
          ? [info.owner]
          : [];
    // 只留真家庭成员：本机登录过的小号也会出现在共享库账号甚至 lenders 里，
    // 但它不属于 Steam 家庭，不该参与角标与统计。
    return raw.filter((id) => state.memberIndex.has(id));
  }

  /** 自己独占的条目也属于自己的持有集合，不能只依据可借用者列表。 */
  function ownedByIds(appid) {
    const ids = holderIds(appid);
    const info = state.appIndex.get(appid);
    const meId = state.data?.me?.accountId;
    if (info?.owner === 0 && meId != null && state.memberIndex.has(meId) && !ids.includes(meId)) ids.push(meId);
    return ids;
  }

  function holderDetails(appid) {
    const info = state.appIndex.get(appid);
    const ids = holderIds(appid);
    const meId = state.data?.me?.accountId ?? null;
    const list = ids.map((id) => {
      const m = state.memberIndex.get(id);
      return {
        accountId: id,
        name: m?.nickname || m?.name || `账号 ${id}`,
        avatar: m?.avatar || '',
        isMe: meId !== null && id === meId,
      };
    });
    // 自己有这份游戏、但 lenders 没把自己列出来（自己独占或自己是主所有者）时补一条
    if (info && info.owner === 0 && !list.some((h) => h.isMe)) {
      const me = state.data?.me;
      list.unshift({
        accountId: 'me',
        name: me?.name || '我',
        avatar: me?.avatar || '',
        isMe: true,
      });
    }
    return { info, list };
  }

  // ---------------------------------------------------------------- 卡片识别
  const APPID_IN_SRC = /\/assets\/(\d+)\//;
  const anchorCache = new WeakMap(); // img 元素 -> { src, anchor }

  /** 从封面图往上找「卡片根」：不能被 overflow 裁剪、不是绝对定位、尺寸要和封面接近。 */
  function computeAnchor(img, imgRect) {
    // 库列表里的 20px 小图标：改找它所在的「整行」，角标贴到行尾
    if (imgRect.width <= 60) {
      let row = img.parentElement;
      for (let i = 0; i < 6 && row && row !== doc.body; i++, row = row.parentElement) {
        const cs = win.getComputedStyle(row);
        const r = row.getBoundingClientRect();
        if (
          r.width >= 200 &&
          r.height >= 18 &&
          r.height <= 48 &&
          cs.overflowX === 'visible' &&
          cs.overflowY === 'visible' &&
          cs.position !== 'absolute' &&
          cs.position !== 'fixed'
        ) {
          return row;
        }
      }
    }
    let node = img.parentElement;
    for (let i = 0; i < 8 && node && node !== doc.body; i++, node = node.parentElement) {
      const cs = win.getComputedStyle(node);
      const r = node.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) continue;
      const noClip = cs.overflowX === 'visible' && cs.overflowY === 'visible';
      const notAbs = cs.position !== 'absolute' && cs.position !== 'fixed';
      const fits =
        r.width >= imgRect.width &&
        r.width <= imgRect.width * 2.4 &&
        r.height >= imgRect.height * 0.85 &&
        r.height <= imgRect.height * 3;
      if (noClip && notAbs && fits) return node;
    }
    return null;
  }

  /** 已知的库卡片样式特征；用于在筛选后只剩少量卡片时仍能认出来。 */
  const knownCardKeys = new Set();

  function cardKey(anchor, rect) {
    return `${String(anchor.className || '')}#${Math.round(rect.width / 20)}`;
  }

  /** 收藏夹预览拼接多个不同游戏；单款游戏卡也可能含两张相同封面，不能仅按图片张数排除。 */
  function isCollectionOverviewCard(anchor) {
    let node = anchor;
    for (let i = 0; i < 9 && node && node !== doc.body; i++, node = node.parentElement) {
      const r = node.getBoundingClientRect();
      if (r.width > 280 || r.height > 280) continue;
      const text = String(node.innerText || '').replace(/\s+/g, ' ').trim();
      if (!/\(\s*\d+\s*\)\s*$/.test(text)) continue;
      const ids = new Set();
      for (const cover of node.querySelectorAll('img[src*="/assets/"]')) {
        const m = APPID_IN_SRC.exec(cover.currentSrc || cover.src || '');
        if (m) ids.add(m[1]);
        if (ids.size > 1) return true;
      }
    }
    return false;
  }

  const libraryListSelector = '.ReactVirtualized__Grid.ReactVirtualized__List';
  function findCards(rowsOnly = null) {
    const raw = [];
    let list = rowsOnly;
    const seen = new Set();
    // 只处理视口附近：虚拟列表会渲染大量屏幕外的卡片，
    // 全部处理过一次要 28ms、峰值 50ms（滚动时明显掉帧），过滤后只剩视口内的几十张。
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    const OVERSCAN = 180;
    let scanned = 0;
    for (const img of (rowsOnly || doc).querySelectorAll('img[src*="/assets/"]')) {
      // 虚拟行换游戏时，currentSrc 在新图加载前可能仍指向上一款游戏。
      const src = img.src || img.currentSrc || '';
      const m = APPID_IN_SRC.exec(src);
      if (!m) continue;
      const appid = Number(m[1]);
      // 商店、新闻或收藏拼图会复用同样的 CDN 路径；不在当前库中的 app 一律不是目标。
      if (!state.appIndex.has(appid)) continue;
      const ir = img.getBoundingClientRect();
      const rowList = ir.width <= 60 && ir.height <= 60 ? img.closest(libraryListSelector) : null;
      if (rowsOnly && rowList !== rowsOnly) continue;
      if (ir.width < (rowList ? 12 : 16) || ir.height < (rowList ? 12 : 16)) continue;
      // Steam 会在游戏卡下叠一张透明的同款封面；角标只应贴在可见那张上。
      if (!rowList && win.getComputedStyle(img.parentElement).opacity === '0') continue;
      // 排除详情页的 hero / logo 大图，它们不是库卡片
      const feature = !rowsOnly && !rowList && !/library_hero|library_logo/.test(src)
        ? familyLensShelfAnchor(img, ir) : null;
      if ((!feature && ir.width > 460) || ir.height > 700) continue;
      if (
        ir.bottom < -OVERSCAN ||
        ir.top > vh + OVERSCAN ||
        ir.right < -OVERSCAN ||
        ir.left > vw + OVERSCAN
      ) {
        continue;
      }
      scanned++;

      let anchor = feature;
      const cached = anchorCache.get(img);
      if (!anchor && cached && cached.src === src && cached.anchor?.isConnected && cached.anchor.contains(img)) {
        anchor = cached.anchor;
      } else if (!anchor) {
        anchor = computeAnchor(img, ir);
        anchorCache.set(img, { src, anchor });
      }
      if (!anchor || seen.has(anchor)) continue;
      const rect = anchor.getBoundingClientRect();
      if (rect.width < 60 || rect.height < 18) continue; // 太小的图标不值得贴角标

      const isLibraryRow = !!rowList && rect.height <= 48 && rect.width >= 200 && rowList.contains(anchor);
      if (isLibraryRow && !list) list = rowList;
      if (rowsOnly && !isLibraryRow) continue;
      if (!isLibraryRow && isCollectionOverviewCard(anchor)) continue;

      /*
       * 左侧栏的「集合」不是游戏，不该贴角标。
       * 集合项（•创作 (12)、Ⅰ 肉鸽 (86)…）的行尾带 "(数字)" 计数，据此排除。
       */
      const rowText = String((isLibraryRow ? anchor.textContent : anchor.innerText) || '').replace(/\s+/g, ' ').trim();
      if (/\(\d+\)\s*$/.test(rowText)) continue;

      seen.add(anchor);
      raw.push({ appid, anchor, img, rect, isLibraryRow, isShelfFeature: !!feature, key: cardKey(anchor, rect) });
    }
    if (rowsOnly) return raw;
    state.stats.scanned = scanned;

    const libraryRightEdge = (list || doc.querySelector(libraryListSelector))?.getBoundingClientRect().right || 0;
    const kept = familyLensKeepCards(raw, knownCardKeys, libraryRightEdge, currentDetailAppId());
    // 卡片样式随 Steam 改版会变，定期忘掉旧特征
    if (knownCardKeys.size > 60) knownCardKeys.clear();
    return kept;
  }

  /**
   * 卡片根如果是 static 定位，角标的 absolute 就会跑到更外层去，
   * 所以补一个 relative；用属性打标记而不是记在 Set 里，避免长跑时攒住已回收的 DOM 节点。
   */
  function markAnchor(el) {
    if (win.getComputedStyle(el).position === 'static') {
      el.style.position = 'relative';
      el.dataset.flPos = '1';
    }
  }

  /** 清理 React 复用节点留下的角标和筛选样式，尤其是游戏卡变成收藏总览卡时。 */
  function cleanStaleCards(cards, root = doc) {
    const active = new Set(cards.map((c) => c.anchor));
    for (const el of root.querySelectorAll('[data-fl-card]')) {
      if (active.has(el)) continue;
      el.querySelector(':scope > .fl-badge')?.remove();
      delete el.dataset.flHidden;
      delete el.dataset.flCard;
      if (el.dataset.flPos) {
        el.style.position = '';
        delete el.dataset.flPos;
      }
    }
  }

  function buildBadge(appid, wide = false) {
    const { info, list } = holderDetails(appid);
    const lenders = state.lenders[appid];
    const label = familyLensBadgeLabel(info, lenders);
    const hasStatus = !!familyLensBadgeStatus(info);
    const multiple = !hasStatus && info.copies > 1;
    const unresolved = multiple && !Array.isArray(lenders);
    const shared = multiple && !unresolved && (info.owner !== 0 || lenders.length > 0);
    const avatarLimit = familyLensBadgeAvatarLimit(wide, state.preferences);
    const badge = doc.createElement('div');
    badge.className = 'fl-badge' + (shared ? ' is-multi' : '') + (wide ? ' fl-badge-row' : '');
    badge.dataset.flAppid = String(appid);

    const avatars = doc.createElement('div');
    avatars.className = 'fl-avatars';
    for (const holder of list.slice(0, avatarLimit)) {
      const avatar = makeAvatar(holder.avatar, holder.accountId,
        holder.isMe ? '我' : (holder.name || '?').slice(0, 1), 'fl-more');
      avatar.title = holder.name + (holder.isMe ? '（你）' : '');
      avatars.appendChild(avatar);
    }
    if (list.length > avatarLimit) {
      const more = doc.createElement('span');
      more.className = 'fl-more';
      more.textContent = '+' + (list.length - avatarLimit);
      more.title = list.slice(avatarLimit).map((h) => h.name).join('、');
      avatars.appendChild(more);
    }
    badge.appendChild(avatars);

    const count = doc.createElement('span');
    count.className = 'fl-count';
    count.textContent = label;
    if (familyLensShouldShowBadgeCount(wide, hasStatus, unresolved, state.preferences)) badge.appendChild(count);

    const hint = hasStatus ? label : unresolved ? '持有者待确认' : '共 ' + label;
    if (list.length) badge.title = list.map((h) => h.name).join(' / ') + (hint ? '　' + hint : '');
    return badge;
  }

  function renderBadges(cards, rowsOnly = false) {
    let n = 0;
    for (const { appid, anchor, rect } of cards) {
      if (!anchor.dataset.flCard) anchor.dataset.flCard = '1';
      const { info, list } = holderDetails(appid);
      if (!rowsOnly) requestFreeStatus(appid);
      // 自己独占的游戏/软件也标明本人；免费许可不冒充家庭副本。
      const visible = info && (info.canonicalType === 1 || info.canonicalType === 2) && list.length > 0;
      const existing = anchor.querySelector(':scope > .fl-badge');
      if (!visible) {
        if (existing) existing.remove();
        continue;
      }
      const wide = rect.width >= rect.height * 4;
      const lenderState = state.lenders[appid] === null ? 'failed' : Array.isArray(state.lenders[appid]) ? state.lenders[appid].length : 'pending';
      const key = `${appid}|${info.copies}|${info.isFree}|${info.excludedFromSharing}|${info.isDemo}|${info.freeToPlayTag}|${lenderState}|${list.map(familyLensMemberVisualKey).join(',')}|${wide ? 'r' : 'c'}|${familyLensBadgeAvatarLimit(wide, state.preferences)}|${wide ? state.preferences.listShowCopyCount : state.preferences.cardShowCopyCount}`;
      if (existing && existing.dataset.flKey === key) {
        n++;
        continue;
      }
      if (existing) existing.remove();
      markAnchor(anchor);
      const badge = buildBadge(appid, wide);
      badge.dataset.flKey = key;
      anchor.appendChild(badge);
      n++;
    }
    if (!rowsOnly) state.stats.badges = n;
  }

  // ---------------------------------------------------------------- 筛选
  function passFilter(appid) {
    if (!state.selectedMembers.length) return true;
    if (!state.appIndex.has(appid)) return familyLensKeepNonSteam(
      state.selectedMembers, state.filterMode, state.data?.me?.accountId,
    ) && familyLensIsNonSteamId(appid);
    const owners = ownedByIds(appid);
    return state.filterMode === 'intersection'
      ? state.selectedMembers.every((id) => owners.includes(id))
      : state.selectedMembers.some((id) => owners.includes(id));
  }

  const nativeFilterStore = host.nativeFilterStore || null;
  let managedHomeCollection = null;
  const managedNativeFilters = new WeakSet();
  let allowedCache = { key: '', ids: new Set(), signature: '' };
  let nativeAppliedKey = '';
  let nativeFilterReady = false;
  let homeOriginalIds = null;
  let homeAppliedIds = null;
  let homeAppliedKey = '';

  function selectionKey() {
    return `${state.filterMode}|${[...state.selectedMembers].sort((a, b) => a - b).join(',')}`;
  }

  function allowedApps() {
    const key = `${selectionKey()}|${state.dataVersion}|${state.lendersVersion}`;
    if (allowedCache.key === key) return allowedCache;
    const ids = familyLensAllowedIds(state.appIndex, state.selectedMembers, state.filterMode, ownedByIds);
    allowedCache = { key, ids, signature: `${selectionKey()}|${[...ids].join(',')}` };
    return allowedCache;
  }

  /** Steam 自己根据筛选对象重建左右列表及网格；只换内存对象，不保存或改动收藏夹。 */
  function applyNativeFilter() {
    const store = nativeFilterStore;
    if (!store?.InitializeAppFilter || !store.m_currentAppFilter || !store.m_collectionsAppFilter) return false;
    const left = store.m_currentAppFilter;
    const right = store.m_collectionsAppFilter;
    const makeFilter = (source, ids) => {
      const clone = store.InitializeAppFilter(source.ToStorageFormat(), true);
      if (!clone || typeof clone.MatchesImpl !== 'function') return null;
      if (ids) {
        const original = clone.MatchesImpl;
        clone.MatchesImpl = function (app) {
          return original.call(this, app) && familyLensAllowsAppId(
            app.appid, ids, state.selectedMembers, state.filterMode, state.data?.me?.accountId,
          );
        };
        managedNativeFilters.add(clone);
      }
      return clone;
    };

    if (!state.selectedMembers.length) {
      if (!managedNativeFilters.has(left) && !managedNativeFilters.has(right)) return true;
      const cleanLeft = managedNativeFilters.has(left) ? makeFilter(left, null) : left;
      const cleanRight = right === left ? cleanLeft : managedNativeFilters.has(right) ? makeFilter(right, null) : right;
      if (!cleanLeft || !cleanRight) return false;
      store.m_currentAppFilter = cleanLeft;
      store.m_collectionsAppFilter = cleanRight;
      nativeAppliedKey = '';
      return true;
    }

    const allowed = allowedApps();
    if (
      nativeAppliedKey === allowed.signature &&
      managedNativeFilters.has(left) &&
      managedNativeFilters.has(right)
    ) return true;
    const nextLeft = makeFilter(left, allowed.ids);
    const nextRight = right === left ? nextLeft : makeFilter(right, allowed.ids);
    if (!nextLeft || !nextRight) return false;
    store.m_currentAppFilter = nextLeft;
    store.m_collectionsAppFilter = nextRight;
    nativeAppliedKey = allowed.signature;
    return true;
  }

  function sameIds(a, b) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((id, i) => id === b[i]);
  }

  /** 库主页「所有游戏」是独立的集合，不读取 m_collectionsAppFilter。只改内存并保留恢复副本。 */
  function syncHomeCollection() {
    const collection = host.getNativeHomeCollection?.() || host.nativeHomeCollection || null;
    if (!collection?.SetApps || !Array.isArray(collection.m_rgApps)) return;
    if (collection !== managedHomeCollection) {
      if (managedHomeCollection && homeOriginalIds) {
        const oldCurrent = managedHomeCollection.m_rgApps;
        const restored = sameIds(oldCurrent, homeAppliedIds)
          ? homeOriginalIds : familyLensMergeHomeIds(homeOriginalIds, oldCurrent, state.appIndex);
        if (!sameIds(oldCurrent, restored)) {
          managedHomeCollection.SetApps(restored);
          managedHomeCollection.ClearAppCounts?.();
        }
      }
      managedHomeCollection = collection;
      homeOriginalIds = null;
      homeAppliedIds = null;
      homeAppliedKey = '';
    }
    const current = collection.m_rgApps;
    if (!state.selectedMembers.length) {
      if (homeOriginalIds) {
        const restored = sameIds(current, homeAppliedIds)
          ? homeOriginalIds : familyLensMergeHomeIds(homeOriginalIds, current, state.appIndex);
        if (!sameIds(current, restored)) {
          collection.SetApps(restored);
          collection.ClearAppCounts?.();
        }
      }
      homeOriginalIds = null;
      homeAppliedIds = null;
      homeAppliedKey = '';
      return;
    }

    // Steam 自己更新了集合时，重新以它的最新完整列表为基准，不能用旧快照盖回去。
    if (!homeOriginalIds) {
      homeOriginalIds = [...current];
      homeAppliedKey = '';
    } else if (!homeAppliedIds || !sameIds(current, homeAppliedIds)) {
      homeOriginalIds = familyLensMergeHomeIds(homeOriginalIds, current, state.appIndex);
      homeAppliedKey = '';
    }
    const allowed = allowedApps();
    if (homeAppliedKey === allowed.signature) return;
    const filtered = homeOriginalIds.filter((id) => familyLensAllowsAppId(
      id, allowed.ids, state.selectedMembers, state.filterMode, state.data?.me?.accountId,
    ));
    if (!sameIds(current, filtered)) {
      collection.SetApps(filtered);
      collection.ClearAppCounts?.();
    }
    homeAppliedIds = filtered;
    homeAppliedKey = allowed.signature;
    state.stats.homeAllGames = filtered.length;
  }

  function syncNativeFilter() {
    try {
      nativeFilterReady = applyNativeFilter();
      syncHomeCollection();
    } catch (e) {
      nativeFilterReady = false;
      console.warn('[family-lens] Steam 原生筛选不可用，回退到可逆隐藏', e);
    }
  }

  /**
   * Millennium 使用 Steam 原生筛选对象重排。其它宿主退回占位隐藏，
   * 不直接 display:none 破坏 React 虚拟列表。
   */
  function renderFilter(cards, rowsOnly = false) {
    const native = nativeFilterReady;
    let hits = 0;
    for (const { appid, anchor } of cards) {
      const ok = passFilter(appid);
      if (!anchor.dataset.flCard) anchor.dataset.flCard = '1';
      if (native || ok) {
        hits++;
        if (anchor.dataset.flHidden) {
          delete anchor.dataset.flHidden;
        }
      } else if (!anchor.dataset.flHidden) {
        anchor.dataset.flHidden = '1';
      }
    }
    if (!rowsOnly) state.stats.filterHits = hits;
  }

  function setFilter(value) {
    if (value !== null) {
      const id = value === 'me' ? state.data?.me?.accountId : Number(value);
      if (!state.memberIndex.has(id)) return;
      value = id;
    }
    const next = familyLensNextSelection(state.selectedMembers, state.filterMode, value);
    state.selectedMembers = next.members;
    state.filterMode = next.mode;
    syncNativeFilter();
    scheduleRender(true);
    toast(state.selectedMembers.length ? `已筛选 ${state.selectedMembers.length} 位成员 · ${state.filterMode === 'intersection' ? '共同持有' : '总共持有'}` : '已显示全部游戏');
  }

  function setFilterMode(mode) {
    const next = familyLensNextMode(state.selectedMembers, state.filterMode, mode);
    if (next.mode === state.filterMode && next.members.length === state.selectedMembers.length) return;
    state.selectedMembers = next.members;
    state.filterMode = next.mode;
    syncNativeFilter();
    scheduleRender(true);
    toast(!state.selectedMembers.length ? '已显示全部游戏'
      : state.filterMode === 'intersection' ? '共同持有：所选成员都拥有' : '总共持有：任一所选成员拥有');
  }

  // ---------------------------------------------------------------- 顶部成员筛选条
  const BAR_ID = 'fl-bar';
  const MEMBER_TOOLTIP_ID = 'fl-member-tooltip';
  let mountedHeaderHost = null;
  let mountedHeaderPosition = null;
  function releaseHeaderHost() {
    if (mountedHeaderHost && mountedHeaderPosition !== null &&
        mountedHeaderHost.style.position === 'relative') mountedHeaderHost.style.position = mountedHeaderPosition;
    mountedHeaderHost = null;
    mountedHeaderPosition = null;
  }
  function hideMemberTooltip() {
    doc.getElementById(MEMBER_TOOLTIP_ID)?.remove();
  }

  function showMemberTooltip(chip, content) {
    hideMemberTooltip();
    const tip = doc.createElement('div');
    tip.id = MEMBER_TOOLTIP_ID;
    tip.className = 'fl-member-tooltip';
    const name = doc.createElement('strong');
    const split = content.lastIndexOf(' · 拥有 ');
    name.textContent = split < 0 ? content : content.slice(0, split);
    tip.appendChild(name);
    if (split >= 0) tip.appendChild(doc.createTextNode(content.slice(split + 3)));
    doc.body.appendChild(tip);
    const position = familyLensTooltipGeometry(chip.getBoundingClientRect(), {
      width: tip.offsetWidth, height: tip.offsetHeight,
    }, { width: win.innerWidth, height: win.innerHeight });
    tip.style.left = `${position.left}px`;
    tip.style.top = `${position.top}px`;
  }
  // 成员总览是核心入口，不保存折叠状态。此前一个很小的“家庭”图标会被误认为
  // 总览消失，且热重载后仍会沿用这个状态。
  try {
    win.localStorage.removeItem('familyLens.barCollapsed');
  } catch (e) {
    /* 忽略 */
  }

  /** 只有库页面 / 游戏详情页才显示我们的界面，商店、社区、好友列表里不打扰。 */
  function isLibraryVisible() {
    if (state.stats.cards > 0) return true;
    if (doc.querySelector('.ReactVirtualized__Grid, .ReactVirtualized__List')) return true;
    if (doc.querySelector('img[src*="library_hero"]')) return true;
    return false;
  }

  const SETTINGS_ID = 'fl-settings-overlay';
  function openSettings() {
    const old = doc.getElementById(SETTINGS_ID);
    if (old) { old.remove(); return; }
    const overlay = doc.createElement('div');
    overlay.id = SETTINGS_ID;
    overlay.className = 'fl-settings-overlay';
    const dialog = doc.createElement('div');
    dialog.className = 'fl-settings-dialog';
    overlay.appendChild(dialog);
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) overlay.remove(); });
    overlay.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') overlay.remove(); });

    const head = doc.createElement('div');
    head.className = 'fl-settings-head';
    const title = doc.createElement('h3');
    title.textContent = '家庭库透视 · 显示设置';
    const close = doc.createElement('button');
    close.type = 'button';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', title.textContent);
    close.textContent = '×';
    close.setAttribute('aria-label', '关闭');
    close.addEventListener('click', () => overlay.remove());
    head.append(title, close);
    dialog.appendChild(head);

    const select = (label, key, choices) => {
      const row = doc.createElement('div');
      row.className = 'fl-settings-row';
      const caption = doc.createElement('span');
      caption.textContent = label;
      const field = doc.createElement('select');
      field.setAttribute('aria-label', label);
      for (const [value, text] of choices) {
        const option = doc.createElement('option');
        option.value = value;
        option.textContent = text;
        field.appendChild(option);
      }
      field.value = String(state.preferences[key]);
      field.addEventListener('change', () => updatePreferences({ [key]: field.value }));
      row.append(caption, field);
      dialog.appendChild(row);
      return field;
    };
    const range = (label, key, min, max, suffix) => {
      const row = doc.createElement('div');
      row.className = 'fl-settings-row';
      const caption = doc.createElement('span');
      caption.textContent = label;
      const control = doc.createElement('div');
      control.className = 'fl-range-control';
      const field = doc.createElement('input');
      field.type = 'range';
      field.setAttribute('aria-label', label);
      field.min = String(min);
      field.max = String(max);
      field.value = String(state.preferences[key]);
      const value = doc.createElement('input');
      value.type = 'number';
      value.min = field.min;
      value.max = field.max;
      value.step = '1';
      value.setAttribute('aria-label', label + '（' + suffix + '）');
      value.title = min + ' – ' + max + ' ' + suffix;
      const unit = doc.createElement('span');
      unit.className = 'fl-range-unit';
      unit.textContent = suffix;
      const syncValue = () => {
        field.style.setProperty('--fill', ((Number(field.value) - min) / (max - min) * 100) + '%');
        value.value = field.value;
      };
      syncValue();
      field.addEventListener('input', () => {
        syncValue();
        updatePreferences({ [key]: Number(field.value) });
      });
      // 等输入完成再限幅，允许从空白逐位输入 65、100 等数值。
      value.addEventListener('focus', () => value.select());
      value.addEventListener('blur', () => {
        if (Number.isFinite(value.valueAsNumber)) {
          field.value = String(Math.max(min, Math.min(max, Math.round(value.valueAsNumber))));
          if (Number(field.value) !== state.preferences[key]) updatePreferences({ [key]: Number(field.value) });
        }
        syncValue();
      });
      value.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Escape') syncValue();
        if (ev.key === 'Enter' || ev.key === 'Escape') {
          ev.preventDefault();
          value.blur();
        }
      });
      control.append(field, value, unit);
      row.append(caption, control);
      dialog.appendChild(row);
      return (disabled) => { field.disabled = value.disabled = disabled; };
    };

    const section = (label) => {
      const heading = doc.createElement('h4');
      heading.textContent = label;
      dialog.appendChild(heading);
    };
    const toggle = (label, key) => {
      const row = doc.createElement('div');
      row.className = 'fl-settings-row';
      const caption = doc.createElement('span');
      caption.textContent = label;
      const control = doc.createElement('label');
      const input = doc.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('aria-label', label);
      input.checked = state.preferences[key];
      input.addEventListener('change', () => updatePreferences({ [key]: input.checked }));
      control.appendChild(input);
      row.append(caption, control);
      dialog.appendChild(row);
    };
    section('详情面板');
    const placementField = select('详情面板位置', 'placement', [
      ['follow', '随封面滚动'], ['sticky', '常驻于详情页'],
      ['hidden', '不显示详情面板'],
    ]);
    const disableVertical = range('垂直偏移', 'verticalInset', 0, 240, 'px');
    const disableHorizontal = range('水平偏移', 'horizontalInset', 0, 200, 'px');
    const disableGap = range('吸附间距', 'stickyGap', 0, 100, 'px');
    range('背景不透明度', 'opacity', 65, 100, '%');
    toggle('显示成员头像', 'showAvatars');
    section('左侧游戏列表');
    toggle('显示列表副本数', 'listShowCopyCount');
    range('左侧列表最多显示头像', 'listAvatarLimit', 1, 5, '个');
    section('游戏卡片');
    toggle('显示卡片副本数', 'cardShowCopyCount');
    range('游戏卡片最多显示头像', 'cardAvatarLimit', 1, 5, '个');

    const footer = doc.createElement('div');
    footer.className = 'fl-settings-footer';
    const note = doc.createElement('p');
    note.className = 'fl-settings-note';
    note.textContent = '设置自动保存到本机当前 Steam 账号。超出头像上限的成员以 +N 表示，副本数仍按实际份数显示。';
    const reset = doc.createElement('button');
    reset.type = 'button';
    reset.textContent = '恢复默认';
    reset.addEventListener('click', () => {
      updatePreferences(familyLensNormalizePreferences(null));
      overlay.remove();
      openSettings();
    });
    footer.append(note, reset);
    dialog.appendChild(footer);
    doc.body.appendChild(overlay);
    close.focus();
    const syncPlacement = () => {
      disableVertical(placementField.value === 'hidden');
      disableHorizontal(placementField.value === 'hidden');
      disableGap(placementField.value !== 'sticky');
    };
    syncPlacement();
    placementField.addEventListener('change', syncPlacement);
  }

  function renderBar() {
    if (!state.data) return;
    let bar = doc.getElementById(BAR_ID);
    const members = state.data.members || [];
    // 只有自己一个人（没加入任何 Steam 家庭，或家庭数据还没加载）时，这条没有意义
    if (!isLibraryVisible() || members.length <= 1) {
      hideMemberTooltip();
      if (bar) bar.style.display = 'none';
      releaseHeaderHost();
      return;
    }
    const header = familyLensFindHeaderHost(doc);
    const headerHost = header?.element || null;
    const mount = headerHost || doc.body;
    if (!bar) {
      bar = doc.createElement('div');
      bar.id = BAR_ID;
      bar.className = 'fl-bar';
    }
    if (mountedHeaderHost !== headerHost) releaseHeaderHost();
    if (headerHost && win.getComputedStyle(headerHost).position === 'static') {
      mountedHeaderPosition = headerHost.style.position;
      headerHost.style.position = 'relative';
    }
    mountedHeaderHost = headerHost;
    if (bar.parentElement !== mount) mount.appendChild(bar);
    bar.classList.toggle('fl-header', !!headerHost);
    bar.classList.toggle('fl-header-topbar', header?.kind === 'topbar');
    bar.dataset.flMount = header?.selector || 'body-fallback';
    bar.style.display = '';
    bar.classList.remove('fl-collapsed');
    const { counts, freebies, unverified } = ownedCounts();
    /*
     * 计数必须进签名：lenders 是分批推送的，数字会一路变，
     * 签名里不带计数的话这条就永远停在第一次渲染的旧数字上。
     */
    const sig =
      members.map(familyLensMemberVisualKey).join(',') +
      '|' +
      selectionKey() +
      '|' +
      members.map((m) => `${counts[m.accountId] ?? 0}:${freebies[m.accountId] ?? 0}`).join(',') +
      `|${unverified.pending}:${unverified.failed}`;
    if (bar.dataset.flSig === sig) return;
    bar.dataset.flSig = sig;
    hideMemberTooltip();
    bar.textContent = '';

    const coverButton = (button) => {
      const hit = doc.createElement('span');
      hit.className = 'fl-hit';
      hit.setAttribute('aria-hidden', 'true');
      button.appendChild(hit);
    };

    const title = doc.createElement('span');
    title.className = 'fl-title';
    title.textContent = '家庭库';
    title.title = `家庭成员筛选 · ${unverified.pending} 个多份条目查询中，${unverified.failed} 个查询失败（未计入成员数）`;
    bar.appendChild(title);

    const makeChip = (label, avatar, value, extraClass = '') => {
      const chip = doc.createElement('button');
      chip.className = 'fl-chip' + extraClass + (state.selectedMembers.includes(value) ? ' fl-on' : '');
      chip.title = label;
      chip.appendChild(makeAvatar(avatar, value, label.slice(0, 1), 'fl-avatar-initial'));
      chip.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setFilter(value);
      }, true);
      return chip;
    };

    const all = doc.createElement('button');
    all.className = 'fl-chip fl-all' + (!state.selectedMembers.length ? ' fl-on' : '');
    all.title = '显示全部（清除筛选）';
    all.textContent = '全部';
    all.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setFilter(null);
    }, true);
    coverButton(all);
    bar.appendChild(all);

    const intersection = doc.createElement('button');
    intersection.className = 'fl-mode' + (state.selectedMembers.length && state.filterMode === 'intersection' ? ' fl-on' : '');
    intersection.textContent = '共同持有';
    intersection.title = '交集：所有已选成员都拥有；再次点击返回总共持有（并集）';
    intersection.disabled = !state.selectedMembers.length;
    intersection.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setFilterMode('intersection');
    }, true);
    coverButton(intersection);
    bar.appendChild(intersection);

    for (const m of members) {
      const label = (m.nickname || m.name || `账号 ${m.accountId}`) + (m.isMe ? '（你）' : '');
      const chip = makeChip(label, m.avatar, m.accountId);
      const owned = counts[m.accountId] ?? 0;
      const free = freebies[m.accountId] ?? 0;
      const n = doc.createElement('span');
      n.className = 'fl-n';
      n.textContent = String(owned);
      chip.appendChild(n);
      coverButton(chip);
      // 提示层挂在 body，避免 Steam 顶栏的横向滚动容器裁切或错位。
      const tooltipText =
        `${label} · 拥有 ${owned} 个游戏/软件` +
        (free ? `（另有 ${free} 个免费游戏/附加内容未计入）` : '');
      chip.removeAttribute('title');
      chip.setAttribute('aria-label', tooltipText);
      chip.addEventListener('mouseenter', () => showMemberTooltip(chip, tooltipText));
      chip.addEventListener('focus', () => showMemberTooltip(chip, tooltipText));
      chip.addEventListener('mouseleave', hideMemberTooltip);
      chip.addEventListener('blur', hideMemberTooltip);
      chip.addEventListener('click', hideMemberTooltip);
      bar.appendChild(chip);
    }
    const settings = doc.createElement('button');
    settings.className = 'fl-settings-button';
    settings.type = 'button';
    const icon = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const gear = doc.createElementNS(icon.namespaceURI, 'path');
    gear.setAttribute('fill', 'currentColor');
    gear.setAttribute('fill-rule', 'evenodd');
    gear.setAttribute('d', 'M10 2h4l.6 2.5 2 .9 2.3-1.3 2.8 2.8-1.3 2.3.8 2 2.3.5v3.5l-2.5.6-.8 1.9 1.2 2.1-2.8 2.7-2.1-1.2-2 .8-.5 2.2h-4l-.6-2.4-2-.8-2.2 1.2-2.7-2.8 1.2-2.2-.8-2-2.3-.5v-3.6l2.5-.6.8-2-1.2-2.2 2.8-2.7 2.1 1.2 2-.8z M12 8.6a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9');
    gear.setAttribute('transform', 'translate(1 0) scale(.91)');
    icon.appendChild(gear);
    settings.appendChild(icon);
    settings.title = '家庭库透视显示设置';
    settings.setAttribute('aria-label', '家庭库透视显示设置');
    settings.addEventListener('click', (ev) => { ev.stopPropagation(); openSettings(); }, true);
    coverButton(settings);
    bar.appendChild(settings);
  }

  // ---------------------------------------------------------------- 详情页面板
  const PANEL_ID = 'fl-panel';
  let panelHero = null;
  let panelTrackingFrame = null;
  let topBarNode = null;
  let urlBarNode = null;
  let detailViewport = null;

  function findDetailViewport(hero) {
    for (let node = hero.parentElement; node && node !== doc.body; node = node.parentElement) {
      if (/^(auto|scroll|overlay)$/.test(win.getComputedStyle(node).overflowY) &&
          node.scrollHeight > node.clientHeight) return node;
    }
    return null;
  }

  function stopPanelTracking() {
    panelHero = null;
    detailViewport = null;
    if (panelTrackingFrame !== null) win.cancelAnimationFrame(panelTrackingFrame);
    panelTrackingFrame = null;
  }

  function syncPanelPosition() {
    const panel = doc.getElementById(PANEL_ID);
    if (!panel || !panelHero || !doc.contains(panelHero)) return;
    const heroRect = panelHero.getBoundingClientRect();
    if (!topBarNode || !doc.contains(topBarNode)) topBarNode = doc.querySelector('.TopBar') || mountedHeaderHost;
    if (!urlBarNode || !doc.contains(urlBarNode)) urlBarNode = doc.querySelector('.URLBarReplacement');
    const headerBottom = Math.max(
      detailViewport?.getBoundingClientRect().top || 0,
      topBarNode?.getBoundingClientRect().bottom || 0,
      urlBarNode?.getBoundingClientRect().bottom || 0,
      mountedHeaderHost ? doc.getElementById(BAR_ID)?.getBoundingClientRect().bottom || 0 : 0,
    );
    const occlusionBottom = state.preferences.placement === 'sticky' && heroRect.bottom <= headerBottom + 3
      ? familyLensActionBarBottom(detailViewport, heroRect, headerBottom, win) : headerBottom;
    const geometry = familyLensPanelGeometry(heroRect, {
      width: win.innerWidth, height: win.innerHeight, headerBottom, occlusionBottom,
    }, panel.offsetHeight, state.preferences);
    const positionSig = `${geometry.top}|${geometry.right}|${geometry.clipTop}|${geometry.hidden}|${state.preferences.opacity}`;
    if (panel.dataset.flPositionSig === positionSig) return;
    panel.dataset.flPositionSig = positionSig;
    const set = (property, value) => { if (panel.style[property] !== value) panel.style[property] = value; };
    set('top', `${geometry.top}px`);
    set('right', `${geometry.right}px`);
    set('clipPath', geometry.clipTop ? `inset(${geometry.clipTop}px 0 0 0)` : '');
    set('visibility', geometry.hidden ? 'hidden' : 'visible');
    const opacity = String(state.preferences.opacity / 100);
    if (panel.style.getPropertyValue('--fl-panel-opacity') !== opacity) {
      panel.style.setProperty('--fl-panel-opacity', opacity);
    }
  }

  function trackPanel() {
    panelTrackingFrame = null;
    if (disposed || !panelHero || !doc.contains(panelHero) || !doc.getElementById(PANEL_ID)) return;
    syncPanelPosition();
    if (state.preferences.placement === 'follow' || state.preferences.placement === 'sticky') {
      panelTrackingFrame = win.requestAnimationFrame(trackPanel);
    }
  }

  function schedulePanelPosition() {
    if (panelTrackingFrame === null && panelHero) panelTrackingFrame = win.requestAnimationFrame(trackPanel);
  }

  function currentDetailHero() {
    const routeId = familyLensDetailRoute(host.getLibraryPath?.(), win.location.hash);
    if (routeId === 0) return null;
    const container = familyLensDetailContainer(doc, win, routeId, nativeFilterStore?.currentGameListSelection?.nAppId);
    if (container) return container;
    // 新版详情页可能没有竖图。用当前页面与横幅的 appid 交叉确认，避开切换时残留的旧图。
    for (const hero of doc.querySelectorAll('img[src*="library_hero"]:not([src*="library_hero_blur"])')) {
      const src = hero.currentSrc || hero.src || '';
      const match = APPID_IN_SRC.exec(src);
      if (!match) continue;
      const rect = hero.getBoundingClientRect();
      if (rect.width < 460 || rect.height < 180 || win.getComputedStyle(hero).visibility === 'hidden') continue;
      const appid = Number(match[1]);
      if (routeId) {
        if (appid !== routeId) continue;
        return { appid, hero };
      }
      // 老客户端无路由时继续要求同一游戏的竖图，防止把主页预加载图当成详情。
      const hasPortrait = [...doc.querySelectorAll(`img[src*="/assets/${appid}/"]`)].some((img) => {
        const portraitSrc = img.currentSrc || img.src || '';
        const standard = portraitSrc.includes('library_600x900');
        const capsule = portraitSrc.includes('library_capsule');
        if (!standard && !capsule) return false;
        const r = img.getBoundingClientRect();
        if (r.width < 60 || r.height < 90 || win.getComputedStyle(img).visibility === 'hidden') return false;
        // 软件常用 library_capsule 而不是 600x900；要求它位于横幅下方的详情栏，
        // 防止把集合网格中的软件封面当作当前详情页。
        return standard || (r.x >= rect.x && r.x < rect.x + 300 && r.y >= rect.y && r.y < rect.bottom + 240);
      });
      if (hasPortrait) return { appid, hero };
    }
    return null;
  }

  function currentDetailAppId() {
    return currentDetailHero()?.appid ?? null;
  }

  function renderPanel() {
    const detail = currentDetailHero();
    const appid = detail?.appid;
    const existing = doc.getElementById(PANEL_ID);
    if (!appid || !state.data || !state.appIndex.has(appid)) {
      if (existing) existing.remove();
      stopPanelTracking();
      return;
    }
    const { info, list } = holderDetails(appid);
    requestFreeStatus(appid);
    // 不属于 Steam 家庭的共享游戏（例如本机小号的独立共享库）不显示这个面板
    if (!list.length && info.owner !== 0) {
      if (existing) existing.remove();
      stopPanelTracking();
      return;
    }

    let panel = existing;
    if (!panel) {
      panel = doc.createElement('div');
      panel.id = PANEL_ID;
      panel.className = 'fl-panel';
    }
    if (panel.parentElement !== doc.body) doc.body.appendChild(panel);
    panel.classList.toggle('fl-no-avatars', !state.preferences.showAvatars);
    if (panelHero !== detail.hero || !detailViewport?.isConnected) detailViewport = findDetailViewport(detail.hero);
    panelHero = detail.hero;
    schedulePanelPosition();
    const lenderState = Array.isArray(state.lenders[appid]) ? `known:${state.lenders[appid].length}` : state.lenders[appid] === null ? 'failed' : 'pending';
    const sig = `${appid}|${info.copies}|${info.isFree}|${info.excludedFromSharing}|${info.isDemo}|${info.freeToPlayTag}|${lenderState}|${list.map(familyLensMemberVisualKey).join(',')}`;
    if (panel.dataset.flSig === sig) return;
    panel.dataset.flSig = sig;
    panel.textContent = '';

    // 空的可借成员列表不能用来判定免费：付费但被禁止家庭共享的游戏也会返回空。
    // 免费与不可共享分别使用 Steam 详情的两个明确标记。
    const rawLenders = state.lenders[appid];
    const lendersKnown = Array.isArray(rawLenders);
    const hasLenders = lendersKnown && rawLenders.length > 0;
    const noLender = lendersKnown && !hasLenders && info.owner === 0 && info.copies > 1;
    const isFree = info.isFree === true;
    const excluded = info.excludedFromSharing === true;
    const visibleCopies = info.owner === 0 && noLender ? 1 : info.copies;

    const h = doc.createElement('h4');
    h.textContent = info.isDemo ? '试玩版（Demo）' : excluded ? '家庭库持有情况' : isFree ? '免费游戏或软件' : `家庭库中共有 ${visibleCopies} 份`;
    panel.appendChild(h);

    const sub = doc.createElement('div');
    sub.className = 'fl-sub';
    sub.textContent = info.isDemo ? '以下仅列出试玩版持有者，拥有试玩版不代表拥有正式版' : excluded
      ? list.length ? `目前可确认 ${list.length} 位成员持有` : '暂未确认持有成员'
      : isFree
      ? '免费许可不计入家庭共享副本数'
      : info.copies > 1 && !lendersKnown
        ? lenderState === 'failed' ? '持有者查询失败；目前仅显示已知来源' : '持有者查询中；目前仅显示已知来源'
      : list.length
        ? `由 ${list.length} 位成员持有`
        : info.owner === 0
          ? '仅你的库拥有（家庭内无重复）'
          : '家庭共享来源';
    panel.appendChild(sub);

    if (excluded) {
      const notice = doc.createElement('div');
      notice.className = 'fl-restrict';
      notice.textContent = info.isDemo ? '此试玩版不支持家庭共享' : '此游戏/软件不支持家庭共享，其他成员的持有情况可能无法显示';
      panel.appendChild(notice);
    }

    for (const holder of list) {
      const row = doc.createElement('div');
      row.className = 'fl-holder';
      row.appendChild(makeAvatar(holder.avatar, holder.accountId,
        holder.isMe ? '我' : (holder.name || '?').slice(0, 1), 'fl-initial'));
      const label = doc.createElement('span');
      label.textContent = holder.name + (holder.isMe ? '（你）' : '');
      row.appendChild(label);
      panel.appendChild(row);
    }

  }

  // ---------------------------------------------------------------- 提示条
  let toastTimer = null;
  function toast(text) {
    let el = doc.getElementById('fl-toast');
    if (!el) {
      el = doc.createElement('div');
      el.id = 'fl-toast';
      el.className = 'fl-toast';
      doc.body.appendChild(el);
    }
    el.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 2600);
  }

  // ---------------------------------------------------------------- 注入到原生「库筛选条件」面板
  const NATIVE_CLS = 'fl-native-group';

  /** 定位原生筛选面板的分组列容器：靠「特色」这个分组标题反查，不依赖 hash 类名。 */
  let cachedColumn = null;
  let lastFilterPanelScanAt = 0;
  function findFilterPanelColumn() {
    if (cachedColumn && doc.contains(cachedColumn) && cachedColumn.childElementCount >= 2) return cachedColumn;
    cachedColumn = null;
    if (Date.now() - lastFilterPanelScanAt < 1200) return null;
    lastFilterPanelScanAt = Date.now();
    const anchor = [...doc.querySelectorAll('div,span')].find(
      (e) =>
        (e.textContent || '').trim() === '特色' &&
        e.childElementCount <= 1 &&
        e.getBoundingClientRect().width > 10,
    );
    if (!anchor) return null;
    const group = anchor.parentElement;
    const column = group && group.parentElement;
    if (!column || column.childElementCount < 2) return null;
    cachedColumn = column;
    return column;
  }

  function buildNativeGroup() {
    const members = state.data?.members || [];
    const { counts: nativeCounts, freebies: nativeFreebies } = ownedCounts();

    const group = doc.createElement('div');
    group.className = NATIVE_CLS;

    const title = doc.createElement('div');
    title.textContent = '家庭成员';
    title.className = 'fl-native-label';
    group.appendChild(title);

    const modes = doc.createElement('div');
    modes.style.cssText = 'display:flex;flex-wrap:wrap;gap:3px;margin-bottom:5px;max-width:165px;';
    for (const [mode, label] of [['all', '全部'], ['intersection', '共同持有']]) {
      const button = doc.createElement('button');
      button.className = 'fl-mode' + ((mode === 'all' ? !state.selectedMembers.length
        : state.selectedMembers.length && state.filterMode === 'intersection') ? ' fl-on' : '');
      button.textContent = label;
      button.title = mode === 'all' ? '显示全部并清除成员选择' :
        '交集：所有已选成员都拥有；再次点击返回总共持有（并集）';
      button.disabled = mode !== 'all' && !state.selectedMembers.length;
      button.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        setFilterMode(mode);
      });
      modes.appendChild(button);
    }
    group.appendChild(modes);

    const list = doc.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:1px;';

    for (const m of members) {
      const active = state.selectedMembers.includes(m.accountId);
      const row = doc.createElement('button');
      row.type = 'button';
      row.dataset.flAccount = String(m.accountId);
      row.className = 'fl-person' + (active ? ' fl-on' : '');
      row.setAttribute('aria-pressed', String(active));
      const box = doc.createElement('span');
      box.className = 'fl-box';
      if (active) box.textContent = '✓';
      row.appendChild(box);
      row.appendChild(makeAvatar(m.avatar, m.accountId, m.isMe ? '我' : (m.name || '?').slice(0, 1), 'fl-initial'));

      const nm = doc.createElement('span');
      nm.textContent = (m.nickname || m.name || `账号 ${m.accountId}`) + (m.isMe ? '（你）' : '');
      nm.style.cssText = 'flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      row.appendChild(nm);

      const cnt = doc.createElement('span');
      const ownedCount = nativeCounts[m.accountId] ?? 0;
      const freeCount = nativeFreebies[m.accountId] ?? 0;
      cnt.textContent = String(ownedCount);
      cnt.style.cssText = 'font-size:11px;color:#8f98a0;';
      row.title =
         `${m.nickname || m.name || m.accountId} · 拥有 ${ownedCount} 个游戏/软件` +
        (freeCount ? `（另有 ${freeCount} 个免费游戏/附加内容未计入）` : '');
      row.appendChild(cnt);

      row.addEventListener('click', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        setFilter(m.accountId);
      });
      list.appendChild(row);
    }

    group.appendChild(list);
    return group;
  }

  function renderNativeGroup() {
    if (!state.data) return;
    const column = findFilterPanelColumn();
    if (!column) return;
    const { counts: nativeCounts, freebies: nativeFree } = ownedCounts();
    // 同筛选条：计数变化也要触发重建，否则数字停在旧值
    const sig =
      (state.data.members || []).map(familyLensMemberVisualKey).join(',') +
      '|' +
      selectionKey() +
      '|' +
      (state.data.members || [])
        .map((m) => `${nativeCounts[m.accountId] ?? 0}:${nativeFree[m.accountId] ?? 0}`)
        .join(',');
    const existing = column.querySelector(':scope > .' + NATIVE_CLS);
    if (existing && existing.dataset.flSig === sig) return;
    if (existing) existing.remove();
    const group = buildNativeGroup();
    group.dataset.flSig = sig;
    column.appendChild(group);
  }

  // ---------------------------------------------------------------- 渲染调度
  // Steam 的 UI 变化极其频繁，这里做两层节流：合并同一轮变更 + 最小渲染间隔，
  // 避免 MutationObserver 与自身写入互相触发把主线程拖满。
  const MIN_RENDER_GAP = 300;
  let scheduled = false;
  let lastRenderAt = 0;
  let timer = null;
  let frame = null;

  function runRender() {
    scheduled = false;
    if (disposed) return;
    lastRenderAt = Date.now();
    const t0 = performance.now();
    // 注入器退出后不会再有新数据，超时就自己收摊，别在界面上留下过期内容
    if (state.data && state.lastDataAt && Date.now() - state.lastDataAt > 90000) {
      console.warn('[family-lens] 注入器已停止推送数据，自动清理界面');
      try {
        api.dispose();
      } catch (e) {
        /* 忽略 */
      }
      return;
    }
    try {
      ensureStyle();
      syncNativeFilter();
      const cards = findCards();
      state.stats.cards = cards.length;
      cleanStaleCards(cards);
      renderBar();
      renderBadges(cards);
      renderFilter(cards);
      renderPanel();
      renderNativeGroup();
    } catch (e) {
      console.warn('[family-lens] render failed', e);
    } finally {
      recordRenderCost(performance.now() - t0);
    }
  }

  /** 记录单次渲染耗时，用来确认插件没有拖慢 Steam（可在 diagnose 里查看）。 */
  function recordRenderCost(ms) {
    const s = state.stats;
    s.renderCount = (s.renderCount || 0) + 1;
    s.renderTotalMs = (s.renderTotalMs || 0) + ms;
    s.avgRenderMs = Math.round((s.renderTotalMs / s.renderCount) * 100) / 100;
    s.lastRenderMs = Math.round(ms * 100) / 100;
    s.maxRenderMs = Math.max(s.maxRenderMs || 0, Math.round(ms * 100) / 100);
  }

  function scheduleRender(immediate = false) {
    if (disposed) return;
    if (immediate) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (frame !== null) {
        win.cancelAnimationFrame(frame);
        frame = null;
      }
      runRender();
      return;
    }
    if (scheduled) return;
    scheduled = true;
    const wait = Math.max(0, MIN_RENDER_GAP - (Date.now() - lastRenderAt));
    timer = setTimeout(() => {
      timer = null;
      frame = win.requestAnimationFrame(() => {
        frame = null;
        runRender();
      });
    }, wait);
  }

  // 列表复用行的速度快于全页刷新。每帧只处理一次列表，不为路过的游戏发起详情请求。
  let rowFrame = null;
  let rowSettle = null;
  const pendingLists = new Set();
  function scheduleRows(list) {
    if (disposed || !state.data) return;
    pendingLists.add(list);
    if (rowFrame !== null) return;
    rowFrame = win.requestAnimationFrame(() => {
      rowFrame = null;
      for (const root of pendingLists) {
        pendingLists.delete(root);
        if (disposed || !root.isConnected) continue;
        const rows = findCards(root);
        cleanStaleCards(rows, root);
        renderBadges(rows, true);
        renderFilter(rows, true);
      }
    });
  }

  // 忽略插件自己的节点写入，避免角标/面板更新反过来触发全页扫描。
  const ownSelector = '#fl-bar,#fl-panel,#fl-member-tooltip,#fl-settings-overlay,#fl-toast,#fl-style,.fl-badge,.fl-native-group';
  const isOwnMutation = (mutation) => {
    if (mutation.target?.nodeType === 1 && mutation.target.closest?.(ownSelector)) return true;
    if (mutation.type !== 'childList') return false;
    const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
    return nodes.length > 0 && nodes.every((node) => node.nodeType === 1 && node.matches?.(ownSelector));
  };
  const observer = new win.MutationObserver((mutations) => {
    for (const mutation of mutations) {
      // React 清空仍在使用的游戏行时，可能只移除插件角标。自身替换或清理不触发补挂。
      if (mutation.type === 'childList' && mutation.target.dataset?.flCard &&
          [...mutation.removedNodes].some(node => node.matches?.('.fl-badge')) &&
          !mutation.target.querySelector(':scope > .fl-badge')) {
        const root = mutation.target.closest(libraryListSelector);
        if (root) scheduleRows(root);
      }
      if (isOwnMutation(mutation)) continue;
      const list = mutation.target.closest?.(libraryListSelector);
      if (list) scheduleRows(list);
      else if (mutation.type === 'childList') {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue;
          const addedList = node.matches(libraryListSelector) ? node : node.querySelector(libraryListSelector);
          if (addedList) scheduleRows(addedList);
        }
      }
      if (mutation.attributeName !== 'src' || list) scheduleRender();
    }
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'src'] });
  // 定时器只是兜底（React 复用 DOM 却没触发 mutation 的情况），
  // 结构变化有 MutationObserver 兜着，所以这里可以放得比较宽，省掉空闲时的渲染。
  const tick = setInterval(() => scheduleRender(), 8000);
  const onNavigation = () => { hideMemberTooltip(); scheduleRender(true); };
  const onScroll = (event) => {
    hideMemberTooltip();
    const list = event.target?.closest?.(libraryListSelector);
    if (list) {
      scheduleRows(list);
      clearTimeout(rowSettle);
      rowSettle = setTimeout(() => {
        rowSettle = null;
        scheduleRows(list);
        scheduleRender();
      }, 100);
      return;
    }
    schedulePanelPosition();
    scheduleRender();
  };
  win.addEventListener('hashchange', onNavigation);
  win.addEventListener('resize', onNavigation);
  doc.addEventListener('scroll', onScroll, true);

  // ---------------------------------------------------------------- 对外接口
  let disposed = false;
  const api = {
    version: VERSION,
    get disposed() {
      return disposed;
    },
    setData,
    setLenders,
    setFilter,
    setFilterMode,
    refresh: () => scheduleRender(true),
    get data() {
      return state.data;
    },
    get stats() {
      return { ...state.stats, selectedMembers: [...state.selectedMembers], filterMode: state.filterMode,
        preferences: { ...state.preferences }, panelTracking: panelTrackingFrame !== null,
        nativeFilter: nativeFilterReady, lendersCached: Object.keys(state.lenders).length };
    },
    diagnose: () => {
      const cards = findCards();
      const { counts, freebies } = ownedCounts();
      // 抽几个多份游戏，看 lenders 到底有没有拿到、键对不对得上
      const sample = [];
      for (const [appid, info] of state.appIndex) {
        if (info.copies > 1 && sample.length < 6) {
          const raw = state.lenders[appid];
          sample.push({
            appid,
            copies: info.copies,
            owner: info.owner,
            lendersRaw: raw ? raw.length : null,
            lendersAccountIds: Array.isArray(raw) ? raw.map((l) => l.accountId) : null,
            inMemberIndex: Array.isArray(raw)
              ? raw.map((l) => state.memberIndex.has(l.accountId))
              : null,
          });
        }
      }
      return {
        hash: win.location.hash,
        href: String(win.location.href).slice(0, 80),
        dataReady: !!state.data,
        appCount: state.appIndex.size,
        memberCount: state.memberIndex.size,
        dataVersion: state.dataVersion,
        lendersVersion: state.lendersVersion,
        lendersCached: Object.keys(state.lenders).length,
        counts,
        freebies,
        lendersSample: sample,
        cards: cards.slice(0, 8).map((c) => {
          const r = c.anchor.getBoundingClientRect();
          return {
            appid: c.appid,
            anchorCls: String(c.anchor.className || '').slice(0, 48),
            box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
            hasBadge: !!c.anchor.querySelector(':scope > .fl-badge'),
          };
        }),
        panel: (() => {
          const panel = doc.getElementById(PANEL_ID);
          const hero = panelHero?.getBoundingClientRect();
          const rect = panel?.getBoundingClientRect();
          return { present: !!panel, placement: state.preferences.placement,
            heroTop: hero ? Math.round(hero.top) : null,
            panelTop: rect ? Math.round(rect.top) : null,
            clipped: panel?.style.clipPath || '', tracking: panelTrackingFrame !== null };
        })(),
        stats: { ...state.stats, selectedMembers: [...state.selectedMembers], filterMode: state.filterMode, nativeFilter: nativeFilterReady },
        barPresent: !!doc.getElementById(BAR_ID),
        barMount: doc.getElementById(BAR_ID)?.dataset.flMount || null,
      };
    },
    dispose: () => {
      if (disposed) return 'disposed';
      disposed = true;
      freeQueue.length = 0;
      observer.disconnect();
      clearTimeout(rowSettle);
      if (rowFrame !== null) win.cancelAnimationFrame(rowFrame);
      pendingLists.clear();
      clearInterval(tick);
      clearTimeout(timer);
      if (frame !== null) win.cancelAnimationFrame(frame);
      clearTimeout(toastTimer);
      stopPanelTracking();
      hideMemberTooltip();
      releaseHeaderHost();
      win.removeEventListener('hashchange', onNavigation);
      win.removeEventListener('resize', onNavigation);
      doc.removeEventListener('scroll', onScroll, true);
      state.selectedMembers = [];
      try {
        applyNativeFilter();
        syncHomeCollection();
      } catch (e) {
        console.warn('[family-lens] 恢复 Steam 原生筛选失败', e);
      }
      // 恢复被我们改过定位的元素
      doc.querySelectorAll('[data-fl-pos]').forEach((el) => {
        el.style.position = '';
        delete el.dataset.flPos;
      });
      // 移除所有注入物（含塞进原生筛选面板里的「家庭成员」分组）
      doc
        .querySelectorAll('.fl-badge, .fl-native-group, #fl-bar, #fl-panel, #fl-settings-overlay, #fl-toast, #fl-style')
        .forEach((el) => el.remove());
      // 解除筛选造成的隐藏，否则库会一直空着
      doc.querySelectorAll('[data-fl-hidden]').forEach((el) => {
        delete el.dataset.flHidden;
      });
      doc.querySelectorAll('.fl-dimmed, .fl-hidden, .fl-filtered-out').forEach((el) => {
        el.classList.remove('fl-dimmed');
        el.classList.remove('fl-hidden');
        el.classList.remove('fl-filtered-out');
      });
      return 'disposed';
    },
  };

  scheduleRender(true);
  return api;
}

export { createFamilyLensUi };
