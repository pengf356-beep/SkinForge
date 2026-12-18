import { createQueries, groupsFor, itemBlocks, filterTiers, matches } from '../src/studio/queries.mjs';
import { createStudio } from '../src/studio/model.mjs';
import { createView } from '../src/studio/view.mjs';
import { demoServices } from '../preview/demo.mjs';

async function runSuite() {
  const done=[];
  function check(name,value) { if (!value) throw Error(name); done.push(name); }
  const settle=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
  function deferred() {
    let resolve,reject;
    const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
    return {promise,resolve,reject};
  }
  let calls=0,time=0;
  const q=createQueries({limit:2,clock:()=>time});
  const count=async()=>({n:++calls});
  const items=await Promise.all(Array.from({length:20},()=>q.read('A',count,false,100)));
  check('同键 20 个并发调用只发一次请求',calls===1 && items.every(x=>x.n===1));
  check('有效期内命中', (await q.read('A',count)).fromCache && calls===1);
  time=100;
  check('到期重取',(await q.read('A',count)).n===2);
  await q.read('B',count);await q.read('A',count);await q.read('C',count);
  check('淘汰最久未访问的记录',(await q.read('B',count)).n===5);
  const first=deferred();
  const normal=q.read('fast',()=>first.promise);
  const forced=q.read('fast',count,true);
  const second=q.read('fast',count,true);
  await settle();
  check('强刷等待普通请求写完且多次刷新合并',calls===5 && second===forced);
  first.resolve({n:0});await normal;await forced;
  check('强刷后缓存不回退',(await q.read('fast',count)).n===6);
  await q.read('fail',async()=>{throw Error('offline')}).catch(()=>{});
  check('失败后可重试',(await q.read('fail',count)).n===7);
  await q.read('stale',async()=>({stale:true}));
  check('过期兜底不会延长有效期',(await q.read('stale',count)).n===8);
  const ticket=q.ticket('skin');
  q.close(); check('卸载后旧响应无效',!ticket());
  const a={heroId:1,skinId:1001};
  const group=groupsFor([{heroId:1,isChroma:true,parentId:1001,skinId:1002},a,{heroId:2}],1);
  check('乱序炫彩正确归组，过滤其他英雄',group.length===1 && group[0].variants.length===2);

  const svc=demoServices();
  const m=createStudio(svc);
  const h=(type,props,...children)=>({type,props,children:children.flat(Infinity).filter(x=>x!==null && x!==false && x!==undefined)});
  const view=createView(h);
  function tree(){return view(m,m.get());}
  function nodes(t=tree()) {return typeof t!=='object' ? [] : [t,...t.children.flatMap(x=>nodes(x))];}
  function label(name) {return nodes().find(x=>x.props?.['aria-label']===name);}
  check('首屏等待态',JSON.stringify(tree()).includes('正在载入'));
  await m.init();await settle();
  check('优先展示阿狸且不预取配装',m.get().hero.id===103 && m.get().skin.heroId===103 && !m.get().build);
  check('支持别名和英文搜索',matches(m.get().hero,'狐狸') && matches(m.get().hero,'ahri'));
  label('收藏皮肤').props.onClick();m.filter('fav');
  check('收藏筛选',m.visible().length===1);
  m.favorite(m.get().group); check('取消最后一个收藏',m.visible().length===0 && !!label('查看全部'));
  m.filter(''); const current=m.get().group;m.step(1);m.step(-1);
  check('键盘前后选择可逆',current===m.get().group);
  await m.apply(); check('应用状态来自记录',m.activeId(m.get().hero)===m.get().skin.skinId);
  await m.apply(true); check('恢复默认后清除标记',m.activeId(m.get().hero)===null);
  m.patch({picker:true,search:'zzzz'});check('搜索空态',!!label('清空搜索'));m.patch({picker:false});
  const older=deferred(), newer=deferred();
  const skinFn=svc.api.getHeroSkins;
  svc.api.getHeroSkins=id=>id===157?older.promise:newer.promise;
  m.select(157);m.select(64);
  check('切英雄立即移除旧皮肤',m.get().skin===null);
  newer.resolve(await skinFn(64));await settle();
  older.resolve(await skinFn(157));await settle();
  check('旧英雄返回不会覆盖新英雄',m.get().skin.heroId===64);
  svc.api.getHeroSkins=skinFn;
  const load=svc.api.getChampionBuild;
  const early=deferred(),late=deferred();
  svc.api.getChampionBuild=(id,lane)=>lane==='mid'?early.promise:late.promise;
  m.changeLane('mid');m.changeLane('top');
  early.reject(Error('old error'));await settle();
  check('旧请求失败不关闭新加载状态',m.get().buildBusy && !m.get().buildError);
  late.resolve(await load(64,'top','kr'));await settle();
  check('显示新分路',m.get().build.position==='top');
  svc.api.getChampionBuild=load;
  m.navigate('build');await settle();
  check('配装页可渲染',!!label('同步符文') && !!label('同步装备'));
  check('选中核心装备进入同步方案',itemBlocks(m.get().build,1).find(x=>x.title==='核心装备').items.includes(7));
  svc.api.applyItemSet=async()=>{throw Error('写入失败');};
  await m.sync('all');check('部分成功明确提示',m.get().toast.includes('符文已完成') && m.get().toast.includes('写入失败'));
  const oldTier=deferred(), getTier=svc.api.getTierList;
  svc.api.getTierList=r=>r==='kr'?oldTier.promise:getTier(r);
  m.navigate('tier');await m.save({opggRegion:'global'});await settle();
  oldTier.resolve(await getTier('kr'));await settle();
  check('换区乱序不串区',m.get().tiers.region==='global' && !!label('刷新梯度榜'));
  m.patch({tierLane:'mid',sort:'winRate',asc:false});const state=m.get();
  const rows=filterTiers(state.tiers,state.byId,state);
  check('按分路和胜率排序',rows.length===2 && rows[0].winRate>rows[1].winRate);
  m.navigate('settings');check('设置可渲染',!!label('选择目录') && !!label('清除全部覆盖'));
  await m.compact();await settle();
  check('迷你窗口可打开',m.get().compact && !!label('恢复大窗口') && !!label('同步推荐'));
  m.patch({pure:true});check('纯原画模式可退出',!!label('退出原画'));
  m.close();return done;
}

console.log(await runSuite());
