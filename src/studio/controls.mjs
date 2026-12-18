const paths = {
  gallery:'M3 5h18v14H3z M3 16l6-6 4 4 3-3 5 5 M15 8h1',
  tier:'M4 19V9h5v10 M9 19V4h6v15 M15 19v-7h5v7 M2 19h20',
  build:'M3 3l4 1 11 11-3 3L4 7z M13 20l7-7 M17 17l4 4 M14 8l4-4 3-1-1 4-4 4 M4 14l6 6 M7 17l-4 4',
  settings:'M4 6h5 M13 6h7 M4 12h10 M18 12h2 M4 18h2 M10 18h10 M9 4h4v4H9z M14 10h4v4h-4z M6 16h4v4H6z',
  search:'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0 M16 16l5 5',
  expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
  compact:'M3 5h18v14H3z M12 11h6v5h-6z',
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7', down:'M6 9l6 6 6-6',
  x:'M6 6l12 12 M6 18L18 6',
  reload:'M20 10a8 8 0 1 0-1 7 M20 4v6h-6',
  heart:'M12 21C6 16 2 13 2 8.5 2 3 9 1 12 7c3-6 10-4 10 1.5C22 13 18 16 12 21Z',
  star:'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z', check:'M4 12l5 5L20 6',
  folder:'M2 6h8l2 2h10v12H2z', reset:'M4 11a8 8 0 1 1 3 7 M4 5v6h6',
  sync:'M13 2L4 14h7l-1 8 10-13h-8z', arrow:'M4 12h16 M14 6l6 6-6 6',
  grid:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z'
};

export function controls(h) {
  const icon = (name,size=18,fill=false)=>h('svg',{width:size,height:size,viewBox:'0 0 24 24',
    fill:fill?'currentColor':'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',
    strokeLinejoin:'round','aria-hidden':true},h('path',{d:paths[name]}));
  const el = (tag,cls,...kids)=>h(tag,{className:cls},...kids);
  const div = (cls,...kids)=>el('div',cls,...kids);
  const span = (cls,...kids)=>el('span',cls,...kids);
  const btn = (title,action,cls,...kids)=>h('button',{type:'button',title,'aria-label':title,
    disabled:!action,onClick:action || undefined,className:cls},...(kids.length?kids:[title]));
  const tool = (title,action,name,cls='')=>btn(title,action,'tool '+cls,icon(name));
  const pick = (name, value, options, action, disabled=false)=>h('select',{'aria-label':name,
    value,onChange:e=>action(e.target.value),disabled},Object.entries(options).map(([v,label])=>
      h('option',{key:v,value:v},label)));
  const search = (title,value,action,id)=>h('label',{className:'field'},icon('search',16),
    h('input',{id,type:'search','aria-label':title,placeholder:title,value,autoComplete:'off',
      onChange:e=>action(e.target.value)}));
  const img = (url,cls,alt,lazy=true)=>url ? h('img',{key:url,alt,className:cls,
    loading:lazy?'lazy':'eager',decoding:'async',draggable:false,
    onError:e=>{e.currentTarget.hidden=true;},src:url}) : null;
  const portrait = hero=>span('portrait',span('',hero?.name?.[0] || '?'),img(hero?.portraitUrl,'',''));
  const blank = (message,retry,busy=false)=>div('blank',busy?span('spinner'):icon('grid',24),
    span('',message),retry && btn('重新加载',retry,'secondary',icon('reload',15),'重新加载'));
  return {icon,el,div,span,btn,tool,pick,search,img,portrait,blank};
}
