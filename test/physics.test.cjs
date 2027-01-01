// 物理：骰子公平、搓牌會蓋牌、牌不出桌、砌牌 144 張全蓋
const R=require('@dimforge/rapier3d-compat'),A=require('assert');const M=require('./load.cjs')(['dice-physics.js','sim.js'],'makeSim,freshLayout,spot,upY,DICE_ARENA');
R.init().then(()=>{const s=M.makeSim(R),P=M.freshLayout();s.load(P);s.release();
 for(let f=0;f<1200;f++){for(let h=0;h<4;h++){const a=h*1.5708+f/120,r=17+9*Math.sin(f/160+h),q=s.hands.get(h)||{m:0};q.tx=r*Math.sin(a)*1.2+7*Math.cos(f/10+h);q.tz=r*Math.cos(a)+7*Math.sin(f/10+h);s.hands.set(h,q)}s.step(1/60)}
 s.read(P);let up=0;for(let i=0;i<144;i++){A(Math.abs(P[i*7])<36&&Math.abs(P[i*7+2])<36);if(M.upY(P,i)>0)up++}console.log('搓 20 秒後仍朝上',up);A(up<50);
 s.buildWalls();while(!s.step(1/60));s.read(P);for(let i=0;i<144;i++)A(M.upY(P,i)<-.99);
 s.table();const f=[0,0,0,0,0,0];let bad=0;for(let n=0;n<400;n++){const now=91234.7+n*7919.3,[x,,z]=M.spot(n%4,0,8.4),a=Math.sin(now*.0037)*.35,c=Math.cos(a),q=Math.sin(a);s.throwDice(x,z,-(x*c-z*q)*7,-(z*c+x*q)*7,now);let r=null;for(let k=0;k<600&&r===null;k++){s.step(1/60);if(k>20)r=s.readDice()}if(r)r.forEach(v=>f[v-1]++);else bad++}
 console.log('骰子各面',f.join(' '),'無效',bad);const e=f.reduce((a,b)=>a+b)/6;A(f.reduce((a,v)=>a+(v-e)**2/e,0)<20.5);A(bad<20);console.log('physics ok')});
