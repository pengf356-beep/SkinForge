import { lanes,pct,sourceName,filterTiers,itemBlocks } from './queries.mjs';

export function dataPages(h,c) {
  const {div,el,span,btn,tool,icon,portrait,pick,img,blank,search} = c;
  const laneTabs = (current,action,all)=>div('tabs',
    Object.entries(all?{'':'全部',...lanes}:lanes).map(([id,label])=>
      btn(label,()=>action(id),current===id?'on':'')));
  const region = (m,s)=>pick('数据区服',s.region,{kr:'韩服 KR',global:'全球'},opggRegion=>m.save({opggRegion}),!!s.lock || !s.config);
  const freshness = data=>data?.stale ? '离线旧数据' : data?.fromCache?'缓存':'';
  let previous, sorted;
  function tier(m,s) {
    const {tiers,byId,sort,asc,tierBusy,tierError} = s;
    const deps = [tiers,byId,sort,asc,s.query,s.tierLane,s.grade];
    if (!previous || deps.some((v,i)=>v!==previous[i])) {
      sorted = tiers ? filterTiers(tiers,byId,s) : [];
      previous = deps;
    }
    const col = (key,label)=>btn(label,()=>m.patch({sort:key,asc:sort===key?!asc:key==='rank'}),
      'sort '+(sort===key?'selected':''),label,sort===key?(asc?' ↑':' ↓'):'');
    return div('data-page',
      div('page-heading',el('h1','','版本梯度'),span('sub',tiers ?
        'OP.GG · '+new Date(tiers.updatedAt*1000).toLocaleString('zh-CN')+' '+freshness(tiers):'OP.GG'),
        div('spacer'),region(m,s),tool('刷新梯度榜',tierBusy?null:()=>m.tiers(true),'reload')),
      div('filters',laneTabs(s.tierLane,tierLane=>m.patch({tierLane}),true),
        div('spacer'),pick('梯度筛选',s.grade,{'':'全部梯度','01':'OP / T1','2':'T2','3+':'T3 及以下'},grade=>m.patch({grade})),
        search('筛选英雄',s.query,query=>m.patch({query}),'tier-search')),
      tiers && tierError && div('warning','更新失败，仍显示上次结果'),
      !tiers ? blank(tierError || '正在读取榜单',tierBusy?null:()=>m.tiers(true),tierBusy):
      !sorted.length ? blank('没有匹配的英雄',()=>m.patch({query:'',grade:'',tierLane:''})) :
      div('table-scroll',div('rank-table',
        div('rank-row table-head',col('rank','排名'),'英雄','分路','梯度',col('winRate','胜率'),col('pickRate','登场率'),
          col('banRate','禁用率'),col('play','场次'),'克制关系',''),
        sorted.map(entry=>{
          const hero = byId.get(entry.championId);
          return h('div',{key:entry.championId+'-'+entry.position,className:'rank-row'},
            span('number',entry.rank===999?'—':entry.rank),
            btn('查看'+(hero?.name || entry.championId)+'皮肤',hero?()=>{m.select(hero.id,entry.position);m.navigate('gallery');}:null,
              'rank-hero',portrait(hero),hero?.name || '#'+entry.championId),
            span('sub',lanes[entry.position]),span('tier t'+entry.tier,entry.tier?'T'+entry.tier:'OP'),
            span(entry.winRate>=.5?'mint':'',pct(entry.winRate)),pct(entry.pickRate),pct(entry.banRate),
            entry.play.toLocaleString('zh-CN'),
            div('faces',entry.counters.slice(0,3).map(x=>
              h('span',{key:x.championId,title:(byId.get(x.championId)?.name || x.championId)+' · '+pct(x.winRate)},portrait(byId.get(x.championId))))),
            btn('查看配装',hero?()=>{m.select(hero.id,entry.position);m.navigate('build');}:null,'link','配装',icon('right',14)));
        }))));
  }
  function build(m,s) {
    const {hero,build:b,buildBusy:busy,buildError:error,statics} = s;
    if (!hero) return blank(s.rosterError || '正在载入英雄目录',s.rosterBusy?null:()=>m.roster(true),s.rosterBusy);
    const allowed = !busy && !s.lock && s.watch.lcuConnected && b;
    const tokens = (ids,kind)=>div('tokens',ids.map((id,i)=>{
      const asset = statics?.[kind]?.[id];
      const label = asset?.name || '#'+id;
      return h('span',{key:i,title:label+' '+(asset?.desc || asset?.shortDesc || '')},
        span('token '+kind,span('',String(id)),img(asset?.icon,'','')),span('token-label',label));
    }));
    const options = (data,kind,chosen,select)=>data.length ? data.map((row,i)=>
      h('button',{type:'button',key:i,className:'option '+(i===chosen?'selected':''),onClick:()=>select(i)},
        div('row',span('radio'),span('', '方案 '+(i+1)),div('spacer'),span('sub',row.play.toLocaleString('zh-CN')+' 场'),
          span('mint',pct(row.winRate))),
        tokens(kind==='runes'?[...row.primaryRuneIds,...row.secondaryRuneIds,...row.statModIds]:row.ids,kind))) :
      div('sub','暂无推荐');
    const block = (title,...kids)=>div('panel',el('h2','',title),...kids);
    const canItems = b && itemBlocks(b,s.core).length>0;
    return div('data-page',
      div('page-heading',btn('切换英雄',()=>m.patch({picker:true}),'build-name',portrait(hero),hero.name,icon('down',14)),
        span('sub',b ? sourceName(b)+' '+freshness(b) : '配装推荐'),div('spacer'),region(m,s),
        tool('刷新配装',busy?null:()=>m.build(true),'reload')),
      div('filters',laneTabs(s.lane || b?.position,m.changeLane),div('spacer'),
        btn('同步推荐',allowed && (canItems || b?.runes.length)?()=>m.sync('all'):null,'primary',
          icon('sync',16),s.lock==='sync'?'同步中…':s.watch.lcuConnected?'同步推荐':'客户端未连接')),
      error && b && div('warning','刷新失败，显示上次结果'),
      !b ? blank(error || '正在加载配装',busy?null:()=>m.build(true),busy) :
      div('scroll-body',div('metrics',
          ...[['胜率',pct(b.summary.winRate)],['登场率',b.summary.pickRate?pct(b.summary.pickRate):'—'],
            ['禁用率',b.summary.banRate?pct(b.summary.banRate):'—'],['对局数',b.summary.play.toLocaleString('zh-CN')]].map(
              ([label,v])=>div('',span('sub',label),el('strong','number',v)))),
        div('build-grid',
          div('stack',block('推荐符文',options(b.runes,'runes',s.rune,rune=>m.patch({rune})),
            btn('同步符文',allowed && b.runes.length?()=>m.sync('runes'):null,'secondary')),
            block('技能加点',span('sub',b.skillMasteries.join('  ›  ') || '暂无加点数据'),
              div('skill-row',b.skillOrder.map(x=>span('skill '+x,x)))),
            block('对位数据',b.counters.map(x=>btn('查看对位英雄',s.byId.has(x.championId)?()=>m.select(x.championId,b.position):null,
              'opponent',portrait(s.byId.get(x.championId)),s.byId.get(x.championId)?.name || x.championId,
              div('spacer'),pct(x.winRate))),!b.counters.length && span('sub','暂无对位数据'))),
          div('stack',block('核心装备',options(b.coreItems,'items',s.core,core=>m.patch({core})),
            btn('同步装备',allowed && canItems?()=>m.sync('items'):null,'secondary')),
            ...[['出门装',b.starterItems],['鞋子',b.boots],['后期备选',b.lastItems]].filter(([,x])=>x.length)
            .map(([name,data])=>block(name,tokens([...new Set(data.flatMap(x=>x.ids))],'items')))))));
  }
  return {tier,build};
}
