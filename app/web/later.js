// 攒着交：断了就留着，连上再交。位置、宽度共用
export default function(url,me,failed){let out={},busy=false;
  async function send(set){Object.assign(out,set);if(busy)return;busy=true;while(Object.keys(out).length){const set=out;out={};try{const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({me,set})});if(!r.ok)throw 0}catch{out={...set,...out};failed();await new Promise(r=>setTimeout(r,3000))}}busy=false}
  return{send,get busy(){return busy}}}
