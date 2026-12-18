import { createQueries, groupsFor, indexHeroes, itemBlocks, lanes, sourceName } from './queries.mjs';

export function createStudio(services) {
  const { api, listen, chooseDir, demo } = services;
  const queries = createQueries();
  let disposed = false, stopWatch, timer, poll, eventRevision = 0;
  let favorites = [];
  try { favorites = JSON.parse(services.storage?.getItem('skinforge:favorites') || '[]'); } catch {}
  const listeners = new Set();
  let state = {
    demo, page:'gallery', compact:false, pure:false, picker:false,
    heroes:[], byId:new Map(), hero:null, groups:[], group:null, skin:null, quality:'',
    favorites:new Set(Array.isArray(favorites) ? favorites : []), swaps:[], config:null,
    rosterBusy:true, skinBusy:false, buildBusy:false, tierBusy:false,
    query:'', search:'', tierLane:'', grade:'', sort:'rank', asc:true,
    lane:null, build:null, tiers:null, statics:null, core:0, rune:0,
    watch:{}, status:{}, toast:'', lock:'', version:'', region:'kr'
  };
  function patch(part) {
    if (disposed) return;
    state = { ...state, ...part };
    listeners.forEach(fn=>fn());
  }
  function note(message) {
    if (disposed) return;
    clearTimeout(timer);
    patch({toast:String(message)});
    timer = setTimeout(()=>patch({toast:''}), 3200);
  }
  async function exclusive(key, action) {
    if (state.lock || disposed) return;
    patch({lock:key});
    try { await action(); } catch (err) { note(err?.message || err); }
    finally { patch({lock:''}); }
  }
  const cachedNote = (result, success) => {
    if (result.stale || result.fromCache) note('未获取到新数据，已保留缓存');
    else note(success);
  };
  const activeId = (hero, swaps=state.swaps) => {
    const x = swaps.find(s=>s.active && s.character.toLowerCase() === hero?.alias.toLowerCase());
    return x?.skin != null ? hero.id*1000 + x.skin : null;
  };

  async function roster(force=false) {
    const valid = queries.ticket('roster');
    patch({rosterBusy:true, rosterError:''});
    try {
      const data = await queries.read('heroes', f=>api.getHeroes(f), force, 300_000);
      if (!valid()) return;
      if (!data.heroes.length) throw Error('英雄目录为空');
      const heroes = indexHeroes(data.heroes);
      const byId = new Map(heroes.map(h=>[h.id,h]));
      const hero = byId.get(state.hero?.id) || byId.get(state.watch.currentChampion) || byId.get(103) || heroes[0];
      patch({heroes, byId, version:data.version, rosterCached:data.fromCache});
      if (force) cachedNote(data,'已更新英雄目录');
      else if (data.stale) note('英雄目录暂时离线，使用上次缓存');
      select(hero.id, state.hero?.id === hero.id ? state.lane : state.watch.assignedPosition || null, force);
    } catch (e) {
      if (valid()) { patch({rosterError:String(e)}); if (state.heroes.length) note(e); }
    } finally { if (valid()) patch({rosterBusy:false}); }
  }

  function select(id, lane=null, force=false) {
    const hero = state.byId.get(id);
    if (!hero) return note('目录中没有该英雄');
    const changed = state.hero?.id !== id;
    if (changed || state.lane !== lane) {
      queries.ticket('build');
      patch({build:null, buildError:'', buildBusy:false, lane, core:0, rune:0});
    }
    patch({hero, picker:false, search:'', ...(changed ? {groups:[], group:null, skin:null, quality:''} : {})});
    if (changed || force || !state.groups.length) void skins(force);
    if (state.page === 'build' || state.compact) void build();
  }
  async function skins(force=false) {
    const hero = state.hero;
    if (!hero) return;
    const valid = queries.ticket('skins');
    patch({skinBusy:true, skinError:''});
    try {
      const data = await queries.read('skins:'+hero.id,f=>api.getHeroSkins(hero.id,f),force,300_000);
      if (!valid()) return;
      const groups = groupsFor(data.skins,hero.id);
      if (!groups.length) throw Error('没有可显示的皮肤');
      const preferred = state.skin?.skinId ?? activeId(hero);
      const group = groups.find(g=>g.variants.some(v=>v.skinId === preferred)) ?? groups.find(g=>!g.isBase) ?? groups[0];
      const skin = group.variants.find(v=>v.skinId === preferred) ?? group.variants[0];
      patch({groups, group, skin, quality:'', skinCached:data.fromCache});
      if (force && data.fromCache) cachedNote(data,'');
      else if (data.stale) note('皮肤目录暂时离线，使用上次缓存');
    } catch (e) {
      if (valid()) { patch({skinError:String(e)}); if (state.group) note(e); }
    } finally { if (valid()) patch({skinBusy:false}); }
  }
  function visible() {
    return state.groups.filter(g=>!state.quality || (state.quality === 'fav'
      ? state.favorites.has(g.skinId) : g.quality === state.quality));
  }
  function focus(group, skin=group?.variants[0]) {
    if (group) patch({group,skin});
  }
  function filter(quality) {
    patch({quality});
    const list = visible();
    if (list.length && !list.includes(state.group)) focus(list[0]);
  }
  function favorite(group) {
    const favorites = new Set(state.favorites);
    if (!favorites.delete(group.skinId)) favorites.add(group.skinId);
    patch({favorites});
    if (state.quality === 'fav') filter('fav');
    try { services.storage?.setItem('skinforge:favorites', JSON.stringify([...favorites])); }
    catch { note('收藏只在本次会话中生效'); }
  }
  function step(n, variant=false) {
    const list = variant ? state.group?.variants : visible();
    if (!list?.length) return;
    const i = list.indexOf(variant?state.skin:state.group);
    const next = list[(i+n+list.length)%list.length];
    if (variant) focus(state.group,next); else focus(next);
  }
  async function tiers(force=false) {
    const valid = queries.ticket('tiers'), region = state.region;
    patch({tierBusy:true, tierError:''});
    try {
      const data = await queries.read('tiers:'+region,f=>api.getTierList(region,f),force);
      if (!valid()) return;
      if (data.region !== region || !data.entries.length) throw Error('本区暂无梯度数据');
      patch({tiers:data});
      if (force) cachedNote(data,'梯度榜已刷新');
    } catch(e) { if (valid()) patch({tierError:String(e)}); }
    finally { if (valid()) patch({tierBusy:false}); }
  }
  async function build(force=false) {
    const {hero,lane,region} = state;
    if (!hero) return;
    const valid = queries.ticket('build');
    patch({buildBusy:true, buildError:''});
    if (!state.statics) void queries.read('static',f=>api.getStaticMeta(f),false,300_000)
      .then(statics=>patch({statics})).catch(()=>{ if (valid()) note('图标暂不可用，显示装备和符文编号'); });
    try {
      const result = await queries.read(['build',hero.id,lane,region].join(':'),f=>api.getChampionBuild(hero.id,lane,region,f),force);
      if (!valid()) return;
      if (result.championId !== hero.id || result.region !== region || (lane && result.position !== lane))
        throw Error('当前分路暂无对应配装，请切换分路');
      patch({build:result, core:0, rune:0});
      if (force) cachedNote(result,sourceName(result)+' 配装已更新');
    } catch(e) { if (valid()) patch({buildError:String(e)}); }
    finally { if (valid()) patch({buildBusy:false}); }
  }
  function changeLane(lane) {
    if (state.lane === lane && state.build) return;
    patch({lane, build:null, rune:0, core:0});
    void build();
  }
  function navigate(page) {
    patch({page, picker:false, pure:false});
    if (page === 'tier') void tiers();
    if (page === 'build') void build();
  }
  function region(next) {
    if (next === state.region) return;
    queries.ticket('tiers');
    queries.ticket('build');
    patch({region:next, build:null, tiers:null, tierBusy:false, buildBusy:false, buildError:'', tierError:''});
    if (state.page === 'tier') void tiers();
    if (state.page === 'build' || state.compact) void build();
  }
  async function save(delta) {
    return exclusive('config',async()=>{
      if (!state.config) throw Error('尚未读取设置');
      const config = await api.saveConfig({...state.config,...delta});
      patch({config});
      region(config.opggRegion);
      note(demo ? '预览设置已更新' : '设置已保存');
    });
  }
  async function folder(detect) {
    try {
      const path = detect ? await api.autoDetectGame() : await chooseDir();
      if (path) await save({leaguePath:path}); else if (demo) note('目录选择仅在桌面版可用'); else if (detect) note('未找到游戏目录，请手动选择');
    } catch (e) { note(e); }
  }
  async function refreshSwaps() {
    const valid = queries.ticket('swaps');
    try { const swaps = await api.listSwaps(); if (valid()) patch({swaps}); }
    catch { if (valid()) note('未能读取已应用记录'); }
  }
  function apply(reset=false) {
    return exclusive('skin',async()=>{
      const {hero,skin,skinBusy} = state;
      if (!hero || skinBusy || (!reset && skin?.heroId !== hero.id)) return;
      if (reset || skin.isBase) await api.restoreSkin(hero.alias);
      else await api.applySkin(hero.alias,hero.id,skin.skinId);
      note((demo?'预览 · ':'') + (reset || skin.isBase ? hero.name+' 已恢复默认' : '已应用 '+skin.name));
      await refreshSwaps();
    });
  }
  function sync(mode) {
    return exclusive('sync',async()=>{
      const {build:b,hero,rune,core,watch,statics} = state;
      if (!b || b.championId !== hero?.id || state.buildBusy) return;
      if (!watch.lcuConnected) throw Error('请先连接客户端');
      const r = b.runes[rune], blocks = itemBlocks(b,core);
      const laneLabel = lanes[b.position] || b.position;
      const completed = [];
      try {
        if (mode !== 'items' && r) {
          const ids = [...r.primaryRuneIds,...r.secondaryRuneIds,...r.statModIds];
          if (ids.length !== 9 || ids.some(id=>!Number.isSafeInteger(id) || id<=0)) throw Error('符文数据不完整');
          const key = statics?.runes[ids[0]]?.name ?? '推荐';
          await api.applyRunePage({name:'[SkinForge] '+hero.name+'·'+laneLabel+' '+key,
            primaryStyleId:r.primaryStyleId, subStyleId:r.subStyleId, selectedPerkIds:ids});
          completed.push('符文');
        }
        if (mode !== 'runes' && blocks.length) {
          if (state.build !== b) throw Error('配装已切换，已停止后续同步');
          await api.applyItemSet({championId:hero.id,championName:hero.name,laneLabel,sourceLabel:sourceName(b),blocks});
          completed.push('装备');
        }
        note(completed.length ? (demo?'模拟同步 · ':'已同步 ')+hero.name+' '+completed.join('与') : '没有可同步的方案');
      } catch (e) { note((completed.length ? completed.join('与')+'已完成，' : '')+String(e)); }
    });
  }
  function compact() {
    return exclusive('window',async()=>{
      const next = !state.compact;
      await api.setWindowMode(next);
      patch({compact:next});
      navigate('gallery');
      if (next) void build();
    });
  }
  function observe(watch) {
    const old = state.watch;
    eventRevision++;
    patch({watch});
    if (watch.autoAcceptedCount > old.autoAcceptedCount) note('已接受匹配');
    if (watch.currentChampion && watch.isLocked &&
      (!old.isLocked || old.currentChampion !== watch.currentChampion)) {
      if (state.byId.has(watch.currentChampion)) select(watch.currentChampion,watch.assignedPosition ?? null);
      if (state.config?.compactOnPick && !state.compact) void compact();
    } else if (watch.currentChampion && watch.currentChampion === state.hero?.id &&
        watch.assignedPosition && watch.assignedPosition !== old.assignedPosition) changeLane(watch.assignedPosition);
    if (watch.lastAutoApplied && JSON.stringify(old.lastAutoApplied) !== JSON.stringify(watch.lastAutoApplied)) void refreshSwaps();
  }
  async function status() {
    const valid = queries.ticket('status');
    try {
      const next = await api.getPatcherStatus();
      if (valid() && JSON.stringify(next)!==JSON.stringify(state.status)) patch({status:next});
    } catch { if (valid()) patch({status:{error:'状态不可用'}}); }
  }
  function toggleService() {
    return exclusive('service',async()=>{
      if (state.status.running) await api.stopPatcher(); else await api.startPatcher();
      await status();
      if (state.status.error) note(state.status.error);
    });
  }
  async function init() {
    const configTask = api.getConfig().then(config=>{patch({config}); region(config.opggRegion);})
      .catch(()=>note('无法读取设置，请重新打开应用'));
    void listen(observe).then(off=>{if (disposed) off(); else stopWatch=off;}).catch(()=>note('客户端事件不可用'));
    const revision = eventRevision;
    void api.getWatchStatus().then(w=>{if(!disposed && eventRevision === revision) observe(w);}).catch(()=>{});
    void status();
    if (!demo) {
      const tick = async()=>{
        if (disposed) return;
        if (!document.hidden) await status();
        if (!disposed) poll=setTimeout(tick,document.hidden?12_000:4_000);
      };
      poll=setTimeout(tick,4000);
    }
    await Promise.all([configTask,refreshSwaps(),roster()]);
  }
  function close() {
    disposed=true;
    stopWatch?.();
    clearTimeout(timer); clearTimeout(poll);
    queries.close();
    listeners.clear();
  }
  return { get:()=>state, subscribe(fn){ listeners.add(fn); return ()=>listeners.delete(fn); },
    init, close, patch, note, roster, select, skins, visible, focus, filter, favorite, step, tiers, build,
    changeLane, navigate, save, folder, activeId, apply, sync, compact, toggleService,
    clear:()=>exclusive('clear',async()=>{
      if (!confirm('清除所有已应用的皮肤覆盖文件？所有英雄将恢复默认外观。')) return;
      const count = await api.clearCache();
      await refreshSwaps();
      note('已清理 '+count+' 个覆盖文件');
    })
  };
}
