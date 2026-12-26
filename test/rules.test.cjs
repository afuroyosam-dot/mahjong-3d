// 規則引擎：台數案例＋自動對局，每一步都檢查 144 張不重複、輸贏總和為 0
const X=require('./load.cjs')(['sim.js','rules.js'],'kindOf,deal,options,act,resolve,bot,settle,encE,decE,tai,wallOrder,shanten,cnt,waits,limit,flowerStep');
const A=require('assert');let sd=5;const rnd=()=>(sd=sd*16807%2147483647)/2147483647;
const pool=()=>{const u=new Set();return k=>{for(let i=0;i<144;i++)if(X.kindOf(i)===k&&!u.has(i)){u.add(i);return i}throw k}};
const RD={q:1,b:100,t:20,s:20,f:0b0011111101};
const T=(hand,win,o={})=>{const g=pool();const m=(o.melds||[]).map(([t,...k])=>({t,i:k.map(g)}));const h=hand.map(g);const w=h[hand.lastIndexOf(win)];const r=X.tai({hand:h,win:w,melds:m,fl:(o.fl||[]).map(g),self:0,seat:1,wind:0,rule:RD,...o,melds:m,fl:(o.fl||[]).map(k=>X.kindOf(136)===k?136:102+k)});return r.n+':'+r.l.map(x=>x.join('')).join(' ')};
const s=(k)=>[k,k+1,k+2],t=k=>[k,k,k];
console.log('門清+正花(夏)', T([...s(0),...s(3),...s(9),...s(12),...t(28-9+0),4,4].slice(0,17),0,{fl:[35]}));
console.log('平胡', T([...s(0),...s(3),...s(9),...s(12),...s(19),4,4],0));
console.log('大三元碰碰', T([...t(31),...t(32),5,5],32,{melds:[['p',...t(33)],['p',...t(3)],['p',...t(12)]]}));
console.log('小三元', T([...t(31),...t(32),33,33,...s(0)],0,{melds:[['c',...s(9)],['c',...s(12)]]}));
console.log('清一色門清自摸', T([...s(0),...s(3),...s(6),...s(0),...s(3),8,8],8,{self:1}));
console.log('五暗刻自摸', T([...t(0),...t(5),...t(10),...t(20),...t(27),9,9],9,{self:1}));
console.log('四暗刻(放槍成刻)', T([...t(0),...t(5),...t(10),...t(20),...t(27),9,9],27));
console.log('全求人', T([9,9],9,{melds:[['c',...s(0)],['c',...s(3)],['p',...t(12)],['p',...t(20)],['p',...t(28)]]}));
console.log('大四喜字一色', T([...t(27),...t(28),...t(29),...t(30),...t(31),32,32],32));
console.log('中洞獨聽', T([...s(0),...s(3),...s(9),...s(12),...t(19),4,4],10));
let st={hu:0,draw:0,self:0,multi:0,kong:0,tai:{},len:0,over:0},t0=Date.now(),n=0,maxw=0;const big=[];
for(let g=0;g<120;g++){const rule={q:1,b:100,t:20,s:20,f:g%2?RD.f:Math.floor(rnd()*1024)};let M={dl:g%4,first:g%4,n:0,q:0,sc:[0,0,0,0]};
 for(let hand=0;hand<60;hand++){const o=[...Array(144).keys()];for(let i=143;i>0;i--){const j=Math.floor(rnd()*(i+1));[o[i],o[j]]=[o[j],o[i]]}
  let {E,seq}=X.deal(o,M.dl,M.n,M.q%4,rule);{let g=0,ev;while(E.s==='flower'&&!E.r&&g++<60){ev=X.flowerStep(E);const all=[...E.w,...E.h.flat(),...E.f.flat()];A.equal(new Set(all).size,144);if(g%3==0)E=X.decE(JSON.parse(JSON.stringify(X.encE(E))),rule);if(ev)st.fl=(st.fl||0)+1}if(!E.r){A(E.h.every(h=>h.every(i=>X.kindOf(i)<34)));A.equal(E.h[E.dl].length,17)}}n++;
  for(let k=0;k<900&&!E.r;k++){const all=[...E.w,...E.h.flat(),...E.f.flat(),...E.d,...E.m.flat().flatMap(m=>m.i),...(E.s==='rob'?[E.l]:[])];A.equal(all.length,144);A.equal(new Set(all).size,144);
   E.h.forEach((h,p)=>{const z=h.length+3*E.m[p].length;A(z===16||(z===17&&E.s==='act'&&E.t===p)||(E.s==='rob'&&p===E.lf&&z===16)||(E.s==='hua'&&E.t===p&&(z===17||z===16)),JSON.stringify([z,E.s,E.t,p]))});
   if(k%37==0){const w=X.encE(E);maxw=Math.max(maxw,JSON.stringify(w).length);E=X.decE(JSON.parse(JSON.stringify(w)),rule)}
   if(E.s==='hua'){st.hua=(st.hua||0)+1;A(X.flowerStep(E));}else if(E.s==='claim'||E.s==='rob'){for(let p=0;p<4;p++){const b=X.bot(E,p);if(b)A(X.act(E,p,...b))}A(X.resolve(E,false)||X.resolve(E,true));}
   else{const b=X.bot(E,E.t);A(b);A(X.act(E,E.t,...b),JSON.stringify(b))}}
  A(E.r);if(E.r.k==='draw'){st.draw++;}else{st.hu++;if(E.r.w[0].f<0)st.self++;if(E.r.w.length>1)st.multi++;for(const w of E.r.w){A.equal(w.p.reduce((a,b)=>a+b),0);for(const [a]of w.l)st.tai[a]=(st.tai[a]||0)+1;if(w.n>14)big.push(w.n+':'+w.l.map(x=>x.join('')).join(' '))}}st.kong+=E.kc;st.len+=E.d.length;
  M=X.settle(M,E);A.equal(M.sc.reduce((a,b)=>a+b),0);if(M.over){st.over++;break}}}
console.log(n,'hands',((Date.now()-t0)/n).toFixed(1)+'ms/hand wire',maxw,JSON.stringify(st));console.log(big.slice(0,4));

console.log('rules ok');
