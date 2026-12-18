import { matches, rarity } from './queries.mjs';

export function gallery(h,c,m,s) {
  const {hero,group:g,skin,groups,quality,favorites} = s;
  const {div,span,el,btn,tool,icon,img,portrait,pick,blank} = c;
  if (!hero) return blank(s.rosterError || '正在载入英雄目录',s.rosterBusy?null:()=>m.roster(true),s.rosterBusy);
  if (!g || !skin) return blank(s.skinError || '正在载入 '+hero.name,s.skinBusy?null:()=>m.skins(true),s.skinBusy);
  const active = m.activeId(hero);
  const isApplied = active === skin.skinId || (skin.isBase && !active);
  const liked = favorites.has(g.skinId);
  const visible = m.visible();
  const name = g.isBase ? '经典原画' : g.name.replace(hero.name,'').trim() || g.name;
  const art = skin.loadingUrl && s.compact ? skin.loadingUrl : skin.artUrl || g.artUrl || hero.portraitUrl;
  const total = groups.length;
  const pos = groups.indexOf(g)+1;
  const num = n=>String(n).padStart(2,'0');
  const options = {'':'所有品质'};
  for (const item of groups) options[item.quality]=rarity[item.quality] || item.quality;
  const stage = div('stage',
    div('art-placeholder',hero.alias.toUpperCase()),
    img(art,'cover',skin.name,false),div('shade'),
    div('stage-tools',tool(s.pure?'退出原画':'查看原画',()=>m.patch({pure:!s.pure}),s.pure?'x':'expand','glass')),
    s.demo && !s.pure && span('demo-badge','预览 · 示例数据'),
    !s.pure && div('stage-copy',
      btn('切换英雄',()=>m.patch({picker:true}),'hero-id',portrait(hero),
        span('',hero.name),span('hero-title',hero.title),icon('down',15)),
      div('eyebrow',span('dash'),hero.alias.toUpperCase(),span('rarity',g.isBase?'默认':rarity[g.quality] || '普通')),
      el('h1',name.length>8?'long':'',name),
      g.variants.length>1 && div('variants',pick('选择炫彩',skin.skinId,
        Object.fromEntries(g.variants.map(v=>[v.skinId,v.isChroma?v.name:'原版配色'])),
        id=>m.focus(g,g.variants.find(v=>v.skinId===Number(id))))),
      div('actions',
        btn(isApplied?'当前使用':skin.isBase?'恢复默认':'应用皮肤',!isApplied && !s.lock && !s.skinBusy?()=>m.apply():null,
          'primary',icon(isApplied?'check':'star',18),s.lock==='skin'?'处理中…':isApplied?'当前使用':skin.isBase?'恢复默认':'应用皮肤'),
        btn(liked?'取消收藏':'收藏皮肤',()=>m.favorite(g),'tool glass '+(liked?'liked':''),icon('heart',18,liked)),
        active && !skin.isBase ? tool('恢复默认外观',!s.lock?()=>m.apply(true):null,'reset','glass') : null)),
    div('pager',tool('上一款',()=>m.step(-1),'left','glass'),span('number',num(pos),span('dim',' / '+num(total))),
      tool('下一款',()=>m.step(1),'right','glass')));
  if (s.pure) return stage;
  return div('gallery-view',stage,
    div('collection-heading',
      el('h2','', '皮肤库',span('count',visible.length)),div('spacer'),
      btn('只看收藏',()=>m.filter(quality==='fav'?'':'fav'),'toggle '+(quality==='fav'?'on':''),
        icon('heart',15,quality==='fav'),span('optional','收藏')),
      pick('按品质筛选',quality==='fav'?'':quality,options,m.filter),
      tool('刷新皮肤目录',s.skinBusy?null:()=>m.skins(true),'reload')),
    visible.length ? h('div',{className:'strip',id:'strip',onWheel:e=>{
      if (Math.abs(e.deltaY)>Math.abs(e.deltaX)) e.currentTarget.scrollLeft+=e.deltaY;
    }},visible.map(item=>{
      const current = item.skinId===g.skinId;
      const chosen = item.variants.some(v=>v.skinId===active) || (!active && item.isBase);
      return h('button',{key:item.skinId,type:'button',title:item.name,'aria-pressed':current,
        className:'tile'+(current?' current':''),onClick:()=>m.focus(item)},
        div('thumbnail',span('art-placeholder',hero.alias),img(item.artUrl || item.loadingUrl,'',''),
          chosen && span('equipped',icon('check',12),'使用中'),
          favorites.has(item.skinId) && span('fav-mark',icon('heart',14,true))),
        span('tile-name',item.isBase?'经典原画':item.name.replace(hero.name,'').trim() || item.name));
    })) : div('empty-strip','还没有收藏。点击原画旁的爱心即可收藏。',btn('查看全部',()=>m.filter(''),'secondary')),
    s.compact && div('companion',btn('查看配装',()=>m.navigate('build'),'secondary','配装',icon('right',15)),
      btn('同步推荐',s.watch.lcuConnected && s.build && !s.buildBusy && !s.lock?()=>m.sync('all'):null,'primary',
        icon('sync',15),s.buildBusy?'配装加载中':'同步推荐')));
}

export function picker(h,c,m,s) {
  const {div,span,btn,search,portrait,tool,icon} = c;
  const list = s.heroes.filter(hero=>matches(hero,s.search));
  function close() { m.patch({picker:false,search:''}); }
  return h('div',{className:'scrim',onClick:e=>{if(e.target===e.currentTarget)close();}},
    h('section',{className:'picker',role:'dialog','aria-modal':true,'aria-label':'选择英雄'},
      div('row',search('英雄名、称号、英文名或关键词',s.search,search=>m.patch({search}),'hero-search'),
        tool('关闭',close,'x')),
      div('section-caption','选择英雄',span('count',list.length)),
      div('hero-grid',list.map(hero=>h('button',{key:hero.id,type:'button',
        className:'hero-option '+(hero.id===s.hero?.id?'selected':''),
        onClick:()=>{m.select(hero.id,hero.id===s.watch.currentChampion?s.watch.assignedPosition:null);
          if (s.page==='tier'||s.page==='settings') m.navigate('gallery');}},
        portrait(hero),div('hero-text',span('',hero.name),span('sub',hero.title)),
        hero.id===s.hero?.id && icon('check',15))),
        !list.length && div('no-hits','没有匹配的英雄',btn('清空搜索',()=>m.patch({search:''}),'secondary')))));
}
