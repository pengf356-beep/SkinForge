// A forced read must run after an older normal read, including its backend cache write.
export function createQueries({limit = 48, clock = Date.now} = {}) {
  const memory = new Map();
  const pending = new Map();
  const epochs = new Map();
  let closed = false;

  function read(key, fetch, force = false, ttl = 60_000) {
    const active = pending.get(key);
    if (active && (!force || active.force)) return active.promise;
    const hit = memory.get(key);
    if (!force && hit && hit.until > clock()) {
      memory.delete(key);
      memory.set(key, hit);
      return Promise.resolve(hit.data);
    }
    memory.delete(key);
    const entry = { force };
    const before = active ? active.promise.catch(() => undefined) : Promise.resolve();
    entry.promise = before.then(() => fetch(force)).then(data => {
      if (!closed && pending.get(key) === entry && ttl > 0) {
        memory.set(key, { data: {...data, fromCache:true}, until: clock() + (data?.stale ? 0 : ttl) });
        while (memory.size > limit && memory.size) memory.delete(memory.keys().next().value);
      }
      return data;
    }).finally(() => {
      if (pending.get(key) === entry) pending.delete(key);
    });
    pending.set(key, entry);
    return entry.promise;
  }

  function ticket(channel) {
    const seq = (epochs.get(channel) ?? 0) + 1;
    epochs.set(channel, seq);
    return () => !closed && epochs.get(channel) === seq;
  }
  return { read, ticket, close() { closed = true; memory.clear(); epochs.clear(); } };
}

export function groupsFor(skins, id) {
  const bases = [], chromas = new Map();
  for (const s of skins) {
    if (s.heroId !== id) continue;
    if (!s.isChroma) bases.push(s);
    else {
      if (!chromas.has(s.parentId)) chromas.set(s.parentId, []);
      chromas.get(s.parentId).push(s);
    }
  }
  return bases.map(s => ({ ...s, variants: [s, ...(chromas.get(s.skinId) ?? [])] }));
}

export const lanes = { top:'上单', jungle:'打野', mid:'中单', adc:'下路', support:'辅助' };
export const rarity = { common:'普通', legend:'传说', epic:'史诗', prestige:'至臻', ultimate:'终极', mythic:'神话', limited:'限定', exalted:'圣堂' };
export const pct = x => Number.isFinite(x) ? (x*100).toFixed(1)+'%' : '—';
export const regionName = r => r === 'kr' ? '韩服' : '全球';
export const sourceName = b => b.source === 'opgg' ? 'OP.GG · '+regionName(b.region) : '腾讯 101';
export const matches = (hero, query) => !query.trim() || Boolean(hero?.index.includes(query.trim().toLowerCase()));
export const indexHeroes = heroes => heroes.map(h => ({...h,
  index:[h.name,h.title,h.alias,...h.keywords].join(' ').toLowerCase()
}));
export function filterTiers(data, heroes, {tierLane, grade, query, sort, asc}) {
  const list = data.entries.filter(e =>
    (!tierLane || e.position === tierLane) &&
    (!grade || (grade === '01' ? e.tier <= 1 : grade === '3+' ? e.tier >= 3 : e.tier === 2)) &&
    matches(heroes.get(e.championId),query));
  return list.sort((a,b) => (asc ? 1 : -1) * (sort === 'rank'
    ? a.tier-b.tier || a.rank-b.rank || b.winRate-a.winRate
    : a[sort]-b[sort]));
}

export function itemBlocks(build, selected) {
  const groups = [];
  const core = build.coreItems[selected] ?? build.coreItems[0];
  const add = (title, items) => { if (items?.length) groups.push({title, items}); };
  add('推荐出门装', build.starterItems[0]?.ids);
  add('鞋子', [...new Set(build.boots.flatMap(x=>x.ids))]);
  add('核心装备', core?.ids);
  const alt = [...build.lastItems,...build.coreItems].flatMap(x=>x.ids);
  add('局势备选', [...new Set(alt)].filter(id=>!core?.ids.includes(id)).slice(0,10));
  return groups;
}
