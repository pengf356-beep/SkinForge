import { rarity } from '../src/studio/queries.mjs';
// Local demonstration. No Tauri IPC, filesystem access or changes to any game.
export function demoServices(storage, remote = false) {
  const cdn='https://game.gtimg.cn/images/lol/act/img/';
  const heroes=[
    [103,'Ahri','阿狸','九尾妖狐','狐狸'],[157,'Yasuo','亚索','疾风剑豪','托儿索'],
    [64,'LeeSin','李青','盲僧','瞎子'],[51,'Caitlyn','凯特琳','皮城女警','女警'],
    [99,'Lux','拉克丝','光辉女郎','光辉'],[92,'Riven','锐雯','放逐之刃','瑞文'],
    [81,'Ezreal','伊泽瑞尔','探险家','EZ'],[412,'Thresh','锤石','魂锁典狱长','辅助'],
    [222,'Jinx','金克丝','暴走萝莉','金克斯'],[84,'Akali','阿卡丽','离群之刺','刺客']
  ].map(([id,alias,name,title,keyword])=>({id,alias,name,title,keywords:[keyword],portraitUrl:cdn+'champion/'+alias+'.png'}));
  const skinsFor = heroId=>{
    const opts=heroId===103 ? [[0,'经典原画','common'],[27,'灵魂莲华','legend'],[7,'电玩女神','epic'],
      [14,'K/DA','epic'],[3,'焰尾妖狐','common'],[15,'至臻 K/DA','prestige'],[5,'偶像歌手','epic'],[6,'风纪委员','common']] :
      [[0,'经典原画','common'],[1,'外观 01','common'],[2,'外观 02','epic'],[3,'外观 03','legend']];
    return opts.map(([n,name,quality])=>({heroId,skinId:heroId*1000+n,name,quality,isBase:n===0,
      artUrl:cdn+'skin/big'+(heroId*1000+n)+'.jpg'}));
  };
  const getHeroSkins=async heroId=>{
    if (remote) {
      try {
        const r=await fetch(cdn+'js/hero/'+heroId+'.js',{credentials:'omit',signal:AbortSignal.timeout(3500)});
        if(!r.ok) throw Error('offline');
        const data=await r.json();
        const url=x=>typeof x==='string' && x.startsWith(cdn)?x:null;
        const skins=data.skins.map(s=>{
          const skinId=Number(s.skinId), parentId=Number(s.chromasBelongId) || skinId;
          const em=s.emblemsName || '';
          return {heroId,skinId,parentId,isBase:skinId===heroId*1000,isChroma:parentId!==skinId,
            quality:Object.keys(rarity).find(k=>em.includes(rarity[k])) || 'common',
            name:s.name,artUrl:url(s.mainImg) || url(s.loadingImg),loadingUrl:url(s.loadingImg)};
        });
        if (skins.some(s=>!s.isChroma)) return {skins};
      } catch {}
    }
    return {skins:skinsFor(heroId)};
  };
  const runeNames=['电刑','猛然冲击','眼球收集器','终极猎人','法力流系带','超然','攻速','适应之力','生命值'];
  const itemNames=['多兰之戒','生命药水','法师之靴','恶意','视界专注','灭世者的死亡之帽','中娅沙漏','虚空之杖'];
  const names=items=>Object.fromEntries(items.map((name,i)=>[i+1,{name}]));
  let running=false, swaps=[];
  const config={leaguePath:null,opggRegion:'kr',compactOnPick:false,autoFocusOnPick:true,minimizeToTray:true,
    autoInjectEnabled:false,autoSwapEnabled:false,autoAcceptEnabled:false,autoAcceptDelayMs:1500,verboseLogging:false};
  const entries=heroes.map((hero,i)=>({championId:hero.id,position:['mid','top','jungle','adc','support'][i%5],
    tier:Math.floor(i/2),rank:i+1,winRate:.535-i*.005,pickRate:.138-i*.009,banRate:.189-i*.011,play:54223-2481*i,
    counters:[1,2,3].map(j=>({championId:heroes[(i+j)%heroes.length].id,winRate:.47-j*.013}))}));
  return {demo:true,storage,listen:async()=>()=>{},chooseDir:async()=>null,api:{
    getHeroes:async()=>({heroes,version:'示例'}),getHeroSkins,getConfig:async()=>config,
    getWatchStatus:async()=>({lcuConnected:true}),getPatcherStatus:async()=>({running}),
    startPatcher:async()=>{running=true;},stopPatcher:async()=>{running=false;},
    saveConfig:async next=>({...next}),getStaticMeta:async()=>({runes:names(runeNames),items:names(itemNames)}),
    listSwaps:async()=>swaps, setWindowMode:async()=>{},autoDetectGame:async()=>null,
    clearCache:async()=>{const n=swaps.length;swaps=[];return n;},
    applySkin:async(character,heroId,skinId)=>{
      swaps=[...swaps.filter(x=>x.character!==character),{character,active:true,skin:skinId-heroId*1000}];
    },
    restoreSkin:async character=>{swaps=swaps.filter(x=>x.character!==character);},
    getTierList:async region=>({region,source:'opgg',entries,updatedAt:1767225600}),
    getChampionBuild:async(championId,lane,region)=>{
      const summary=entries.find(x=>x.championId===championId);
      return {championId,position:lane || summary.position,region,source:'opgg',summary,
        runes:[{play:10427,winRate:.524,primaryRuneIds:[1,2,3,4],secondaryRuneIds:[5,6],statModIds:[7,8,9]}],
        starterItems:[{ids:[1,2]}],boots:[{ids:[3]}],coreItems:[{play:9072,winRate:.538,ids:[4,5,6]},
          {play:3502,winRate:.52,ids:[4,7,6]}],lastItems:[{ids:[8]}],counters:summary.counters,
        skillOrder:'QWEQQRQWQWRWWEE'.split(''),skillMasteries:['Q','W','E']};
    },
    applyRunePage:async()=>({}),applyItemSet:async()=>({})
  }};
}
