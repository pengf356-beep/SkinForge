import { controls } from './controls.mjs';
import { gallery,picker } from './gallery.mjs';
import { dataPages } from './data.mjs';

export function createView(h) {
  const c = controls(h);
  const {div,span,btn,el,tool,icon,blank,pick} = c;
  const {build,tier} = dataPages(h,c);
  function settings(m,s) {
    const config=s.config, busy=!!s.lock;
    if (!config) return blank('无法读取设置，请重新打开应用');
    const row = (label,element)=>div('setting',span('',label),element);
    const toggle = (label,key)=>row(label,h('button',{type:'button','aria-label':label,
      className:'switch',role:'switch','aria-checked':config[key],disabled:busy,
      onClick:()=>m.save({[key]:!config[key]})},span('knob')));
    return div('data-page',
      div('page-heading',el('h1','','设置'),span('sub','更改自动保存'),div('spacer'),
        span('sub',s.version && '目录 '+s.version)),
      div('scroll-body settings',
        div('panel',el('h2','','游戏与目录'),div('path',icon('folder'),config.leaguePath || '尚未选择游戏目录'),
          div('row wrap',btn('选择目录',busy?null:()=>m.folder(false),'secondary'),
          btn('自动检测',busy?null:()=>m.folder(true),'secondary'),
          btn('刷新英雄和当前皮肤',s.rosterBusy || s.skinBusy?null:()=>m.roster(true),'secondary')),
          row('数据区服',pick('选择数据区服',s.region,{kr:'韩服 KR',global:'全球'},opggRegion=>m.save({opggRegion}),busy))),
        div('panel',el('h2','','客户端与窗口'),
          toggle('锁定英雄时置前','autoFocusOnPick'),toggle('锁定后切换迷你窗口','compactOnPick'),
          toggle('关闭窗口时最小化到托盘','minimizeToTray'),toggle('自动接受对局','autoAcceptEnabled'),
          config.autoAcceptEnabled && row('确认延时',pick('确认延时',config.autoAcceptDelayMs,
            {0:'立即',1000:'1 秒',1500:'1.5 秒',2000:'2 秒',3000:'3 秒',5000:'5 秒'},
            ms=>m.save({autoAcceptDelayMs:Number(ms)}),busy))),
        div('panel',el('h2','','外观服务'),row(s.status.running?'正在运行':'未运行',
          btn(s.status.running?'停止服务':'启动服务',busy?null:m.toggleService,'secondary')),
          s.status.error && span('warning',s.status.error),
          toggle('应用启动时开启服务','autoInjectEnabled'),toggle('跟随客户端皮肤选择','autoSwapEnabled'),
          toggle('详细日志','verboseLogging'),
          row('恢复所有英雄的默认外观',btn('清除全部覆盖',busy?null:m.clear,'danger')))));
  }
  function render(m,s) {
    const navigation = [['gallery','皮肤库'],['build','配装'],['tier','梯度榜']];
    const nav = el('nav','',navigation.map(([id,name])=>
      btn(name,()=>m.navigate(id),s.page===id?'active':'',icon(id,17),name)));
    const header = el('header','',
      btn('SkinForge 首页',()=>m.navigate('gallery'),'brand',
        h('svg',{width:31,height:31,viewBox:'0 0 32 32',fill:'currentColor','aria-hidden':true},
          h('path',{d:'M0 4h7l10 18-3.5 6z M13 4h6l2.6 5.1L25 4h7L20 24 16.7 18 18.5 15z'})),
        span('word','SkinForge'),span('lite','v1.0')),
      nav,div('spacer'),
      btn('搜索英雄',()=>m.patch({picker:true}),'switch-hero',icon('search',17),span('optional','搜索英雄'),el('kbd','','/')),
      span('connection '+(s.watch.lcuConnected?'online':''),span('dot'),
        span('optional',s.demo?'模拟预览':s.watch.lcuConnected?'已连接':'未连接')),
      tool(s.compact?'恢复大窗口':'迷你窗口',s.lock?null:m.compact,s.compact?'expand':'compact'),
      tool('设置',()=>m.navigate(s.page==='settings'?'gallery':'settings'),'settings',s.page==='settings'?'on':''));
    const panel = s.page==='gallery'?gallery(h,c,m,s):s.page==='tier'?tier(m,s):s.page==='build'?build(m,s):settings(m,s);
    return h('div',{className:'app'+(s.compact?' compact':'')+(s.pure?' pure':'')},
      h('div',{className:'frame',inert:s.picker || undefined},!s.pure && header,
        h('main',{key:s.page},panel)),s.picker && picker(h,c,m,s),
      s.toast && h('div',{role:'status',className:'toast'},s.toast,tool('关闭提示',()=>m.patch({toast:''}),'x')));
  }
  return render;
}

export function bindKeys(m,doc) {
  function onKey(e) {
    const s=m.get();
    if (e.isComposing || e.altKey) return;
    if (e.key==='Escape') {
      if (s.picker) m.patch({picker:false,search:''});
      else if (s.pure) m.patch({pure:false});
      else if (s.page!=='gallery') m.navigate('gallery');
      return;
    }
    if (s.picker) {
      if (e.key==='Tab') {
        const items=doc.querySelectorAll('.picker input,.picker button:not(:disabled)');
        if (e.shiftKey && doc.activeElement===items[0]) {e.preventDefault();items[items.length-1]?.focus();}
        else if (!e.shiftKey && doc.activeElement===items[items.length-1]) {e.preventDefault();items[0]?.focus();}
      }
      if (e.key==='Enter' && e.target.id==='hero-search') doc.querySelector('.hero-option')?.click();
      return;
    }
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.key==='/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='k')) {
      e.preventDefault(); m.patch({picker:true}); return;
    }
    if (s.page!=='gallery' || e.metaKey || e.ctrlKey) return;
    if (['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault(); m.step(['ArrowRight','ArrowDown'].includes(e.key)?1:-1,['ArrowDown','ArrowUp'].includes(e.key));
    } else if(e.key==='Enter' && !s.pure && e.target.tagName!=='BUTTON' && !e.repeat && s.skin && !s.skinBusy) {
      e.preventDefault(); void m.apply();
    }
  }
  doc.addEventListener('keydown',onKey);
  return ()=>doc.removeEventListener('keydown',onKey);
}

export function afterPaint(s,doc,prev) {
  if(s.picker && !prev?.picker) doc.getElementById('hero-search')?.focus();
  if(!s.picker && prev?.picker) doc.querySelector('.switch-hero')?.focus({preventScroll:true});
  if(s.group!==prev?.group || s.quality!==prev?.quality || s.page!==prev?.page || s.pure!==prev?.pure)
    doc.querySelector('.tile.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
